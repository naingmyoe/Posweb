import { apiFetch, getSavedSession, type GatewayOp } from './api';
import { isProtectedPaymentMethod, normalizePaymentLabel } from './format';
import { idbClear, idbDelete, idbGet, idbGetAll, idbPut, idbPutMany } from './idb';
import type {
  CartItem,
  ExpenseCategory,
  ExpenseRecord,
  MasterItem,
  OrderRecord,
  Product,
  StockAdjustment,
  UnitTier,
  UserSession,
  VoucherItemRecord,
} from '../types';

export function resolveProductImageUrl(rawUri?: string): string {
  const s = String(rawUri || '').trim();
  if (!s) return '';
  if (s.startsWith('data:') || s.startsWith('blob:') || s.startsWith('/api/_asset/')) {
    return s;
  }
  const toAssetPath = (rawFile: string) => {
    const segs = rawFile.split('/').filter(Boolean).map((seg) => encodeURIComponent(seg));
    return segs.length > 0 ? `/api/_asset/${segs.join('/')}` : '';
  };
  if (s.startsWith('http://') || s.startsWith('https://')) {
    try {
      const parsed = new URL(s);
      const marker = '/api/product-image/';
      const idx = parsed.pathname.indexOf(marker);
      if (idx >= 0) {
        const file = parsed.pathname.slice(idx + marker.length).replace(/^\/+/, '');
        return toAssetPath(file) || s;
      }
    } catch {
      // ignore invalid URL
    }
    return s;
  }
  const cleaned = s.replace(/^\/?(?:api\/)?product-image\//, '').replace(/^\/+/, '');
  return toAssetPath(cleaned);
}

export function compressImageFileToDataUrl(file: File, maxDim = 720, maxBytes = 175 * 1024): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('ပုံဖိုင် ဖတ်၍မရပါ'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('ပုံ Format မမှန်ကန်ပါ'));
      img.onload = () => {
        let w = img.width || 1;
        let h = img.height || 1;
        if (w > maxDim || h > maxDim) {
          if (w >= h) {
            h = Math.round((h * maxDim) / w);
            w = maxDim;
          } else {
            w = Math.round((w * maxDim) / h);
            h = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('Canvas context unavailable'));
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);

        const qualities = [0.82, 0.68, 0.54, 0.4, 0.28];
        let out = canvas.toDataURL('image/jpeg', 0.82);
        for (const q of qualities) {
          out = canvas.toDataURL('image/jpeg', q);
          const approxBytes = Math.ceil((out.length * 3) / 4);
          if (approxBytes <= maxBytes) break;
        }
        resolve(out);
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export async function uploadProductImageToCloud(
  session: UserSession | null,
  dataUrl: string,
  previousImageUri = '',
  productId: number | null = null,
  productName = ''
): Promise<{ ok: boolean; imageUri: string; message?: string }> {
  if (!session?.authToken || !navigator.onLine || !dataUrl || !dataUrl.startsWith('data:')) {
    return { ok: false, imageUri: dataUrl };
  }
  try {
    const { statusCode, data } = await apiFetch<{ imageUri?: string }>(
      's01',
      {
        payload: {
          userPhone: session.phoneNo,
          imageBase64: dataUrl,
          mimeType: 'image/jpeg',
          previousImageUri: previousImageUri || '',
          productId: productId || null,
          productName: productName || '',
        },
      },
      session,
      20000
    );
    if (statusCode === 200 && data.success && data.imageUri) {
      return { ok: true, imageUri: data.imageUri };
    }
    return { ok: false, imageUri: dataUrl, message: data.message || '' };
  } catch (err: unknown) {
    return { ok: false, imageUri: dataUrl, message: err instanceof Error ? err.message : '' };
  }
}

export async function deleteProductImageFromCloud(
  session: UserSession | null,
  imageUri: string,
  productId: number | null = null,
  productName = ''
): Promise<boolean> {
  if (!session?.authToken || !navigator.onLine || !imageUri || imageUri.startsWith('data:')) return false;
  try {
    const { statusCode, data } = await apiFetch(
      's02',
      {
        payload: {
          userPhone: session.phoneNo,
          imageUri,
          productId: productId || null,
          productName: productName || '',
          clearProductUri: true,
        },
      },
      session
    );
    return statusCode === 200 && !!data.success;
  } catch {
    return false;
  }
}

export function generateRoleReceiptNo(role: string, dateObj: Date = new Date(), isPurchase = false): string {
  let prefix = 'A';
  if (isPurchase) {
    prefix = 'P';
  } else {
    const r = String(role || 'ADMIN').trim().toUpperCase();
    if (r.startsWith('C')) prefix = 'C';
    else if (r.startsWith('M')) prefix = 'M';
  }
  const yy = String(dateObj.getFullYear()).slice(-2);
  const mm = String(dateObj.getMonth() + 1).padStart(2, '0');
  const dd = String(dateObj.getDate()).padStart(2, '0');
  const rand8 = String(Math.floor(10000000 + Math.random() * 90000000));
  return `${prefix}${yy}${mm}${dd}-${rand8}`;
}

function isDeletedVoucherRecord(v: Record<string, unknown> | null | undefined): boolean {
  if (!v) return true;
  if (v.isDeleted === true || v.is_deleted === true || v.is_deleted === 1 || v.isDeleted === 1) return true;
  if (v.deleted === true || v.deleted === 1) return true;
  if (Number(v.deletedAt || v.deleted_at || 0) > 0) return true;
  const st = String(v.status || '').trim().toLowerCase();
  if (st === 'deleted' || st === 'cancelled' || st === 'void') return true;
  return false;
}

function mapSingleRawItem(it: Record<string, unknown>): VoucherItemRecord {
  const qty = Number(it.quantity ?? it.qty ?? it.count ?? it.itemQty ?? it.item_qty ?? it.soldQty ?? it.sold_qty ?? 1) || 1;
  const sell = Number(it.sellingPrice ?? it.selling_price ?? it.price ?? it.unitPrice ?? it.unit_price ?? it.salePrice ?? it.sale_price ?? it.rate ?? 0) || 0;
  const buy = Number(it.purchasePrice ?? it.purchase_price ?? it.costPrice ?? it.cost_price ?? it.buyPrice ?? it.buy_price ?? 0) || 0;
  const total = Number(it.totalPrice ?? it.total_price ?? it.lineTotal ?? it.line_total ?? it.amount ?? it.subTotal ?? it.subtotal ?? qty * sell) || qty * sell;

  return {
    productId: Number(it.productId ?? it.product_id ?? it.itemId ?? it.item_id ?? 0) || 0,
    productName: String(it.productName ?? it.product_name ?? it.itemName ?? it.item_name ?? it.title ?? it.name ?? 'Item').trim(),
    quantity: qty,
    purchasePrice: buy,
    sellingPrice: sell,
    lineTotal: total,
    unitName: String(it.unitName ?? it.unit_name ?? it.unit ?? it.uom ?? '').trim(),
    conversionFactor: Math.max(1, Number(it.conversionFactor ?? it.conversion_factor ?? 1) || 1),
  };
}

function parseRawItemsValue(raw: unknown): VoucherItemRecord[] {
  if (!raw) return [];
  let arr: unknown = raw;
  if (typeof arr === 'string') {
    const trimmed = arr.trim();
    if (!trimmed) return [];
    try {
      arr = JSON.parse(trimmed);
    } catch {
      return [];
    }
  }
  if (arr && typeof arr === 'object' && !Array.isArray(arr)) {
    const obj = arr as Record<string, unknown>;
    if (Array.isArray(obj.items)) arr = obj.items;
    else if (Array.isArray(obj.voucherItems)) arr = obj.voucherItems;
    else if (Array.isArray(obj.voucher_items)) arr = obj.voucher_items;
  }
  if (!Array.isArray(arr)) return [];
  return (arr as Record<string, unknown>[]).filter((it) => it && !isDeletedVoucherRecord(it)).map(mapSingleRawItem);
}

function normalizeVoucherItemsArray(
  vWrap: Record<string, unknown>,
  vObj: Record<string, unknown>,
  globalItemsPool: Record<string, unknown>[] = []
): VoucherItemRecord[] {
  const candidates = [
    vWrap?.items,
    vWrap?.voucherItems,
    vWrap?.voucher_items,
    vWrap?.lineItems,
    vWrap?.line_items,
    vWrap?.details,
    vWrap?.products,
    vObj?.items,
    vObj?.voucherItems,
    vObj?.voucher_items,
    vObj?.lineItems,
    vObj?.line_items,
    vObj?.details,
    vObj?.itemsJson,
    vObj?.items_json,
    vObj?.voucherItemsJson,
    vObj?.voucher_items_json,
  ];
  for (const cand of candidates) {
    const parsed = parseRawItemsValue(cand);
    if (parsed.length > 0) return parsed;
  }

  if (Array.isArray(globalItemsPool) && globalItemsPool.length > 0) {
    const rNo = String(vObj?.receiptNo || vObj?.receipt_no || vWrap?.receiptNo || vWrap?.receipt_no || '').trim();
    const vId = String(vObj?.id ?? vObj?.voucherId ?? vObj?.voucher_id ?? vWrap?.id ?? '').trim();

    const matched = globalItemsPool.filter((it) => {
      if (!it || isDeletedVoucherRecord(it)) return false;
      const itRNo = String(it.receiptNo ?? it.receipt_no ?? it.voucherReceiptNo ?? it.voucher_receipt_no ?? it.orderNo ?? it.order_no ?? '').trim();
      const itVId = String(it.voucherId ?? it.voucher_id ?? it.orderId ?? it.order_id ?? '').trim();
      if (rNo && itRNo && rNo === itRNo) return true;
      if (rNo && itVId && rNo === itVId) return true;
      if (vId && itVId && vId === itVId) return true;
      return false;
    });
    if (matched.length > 0) return matched.map(mapSingleRawItem);
  }
  return [];
}

async function pushMasterToCloud(
  session: UserSession | null,
  op: GatewayOp,
  bodyPayload: Record<string, unknown>
): Promise<boolean> {
  if (!session?.authToken || !navigator.onLine) return false;
  try {
    const { statusCode, data } = await apiFetch(
      op,
      {
        payload: {
          userPhone: session.phoneNo,
          ...bodyPayload,
        },
      },
      session
    );
    return Boolean(statusCode >= 200 && statusCode < 300 && data.success !== false);
  } catch {
    return false;
  }
}

export async function getAllGroups(): Promise<MasterItem[]> {
  const list = await idbGetAll<MasterItem>('groups');
  return list.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
}

export async function saveGroupItem(item: Partial<MasterItem>, session?: UserSession | null) {
  const s = session || (await getSavedSession());
  if (isCashierRole(s)) return { ok: false, message: 'Cashier အကောင့်ဖြင့် ပြင်ဆင်ခွင့် မရှိပါ' };
  const name = String(item.name || '').trim();
  if (!name) return { ok: false, message: 'အမျိုးအစားအမည် ဖြည့်ပါ' };
  const prevExisting = item.id ? await idbGet<MasterItem>('groups', item.id) : null;
  const oldName = String(prevExisting?.name || '').trim();
  const allExisting = await getAllGroups();
  const dup = allExisting.find((g) => String(g.id) !== String(item.id || '') && g.name.trim().toLowerCase() === name.toLowerCase());
  const targetId = item.id || dup?.id || `grp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const record: MasterItem = { id: targetId, name, syncStatus: 'pending', updatedAt: Date.now() };
  await idbPut('groups', record);
  const allGroups = await getAllGroups();
  const deletedGroups = oldName && oldName.toLowerCase() !== name.toLowerCase() ? [oldName] : [];
  const cloudSynced = await pushMasterToCloud(s, 's03', {
    groups: allGroups.map((g) => g.name),
    deletedGroups,
  });
  if (cloudSynced) {
    for (const g of allGroups) {
      g.syncStatus = 'synced';
      await idbPut('groups', g);
    }
    record.syncStatus = 'synced';
  }
  return { ok: true, record, cloudSynced };
}

export async function deleteGroupItem(id: string, session?: UserSession | null, fallbackName = '') {
  const s = session || (await getSavedSession());
  if (isCashierRole(s)) return { ok: false, cloudSynced: false };
  const existing = await idbGet<MasterItem>('groups', id);
  const targetName = String(existing?.name || fallbackName || '').trim();
  const all = await idbGetAll<MasterItem>('groups');
  for (const g of all) {
    if (String(g.id) === String(id) || (targetName && String(g.name || '').trim().toLowerCase() === targetName.toLowerCase())) {
      await idbDelete('groups', g.id);
    }
  }
  const remaining = await getAllGroups();
  let cloudSynced = false;
  if (targetName) {
    const delOk = await pushMasterToCloud(s, 's04', { groupName: targetName });
    const listOk = await pushMasterToCloud(s, 's03', {
      groups: remaining.map((g) => g.name),
      deletedGroups: [targetName],
    });
    cloudSynced = delOk || listOk;
  }
  return { ok: true, cloudSynced };
}

export async function getAllUnits(): Promise<MasterItem[]> {
  const list = await idbGetAll<MasterItem>('units');
  return list.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
}

export async function saveUnitItem(item: Partial<MasterItem>, session?: UserSession | null) {
  const s = session || (await getSavedSession());
  if (isCashierRole(s)) return { ok: false, message: 'Cashier အကောင့်ဖြင့် ပြင်ဆင်ခွင့် မရှိပါ' };
  const name = String(item.name || '').trim();
  if (!name) return { ok: false, message: 'ယူနစ်အမည် ဖြည့်ပါ' };
  const prevExisting = item.id ? await idbGet<MasterItem>('units', item.id) : null;
  const oldName = String(prevExisting?.name || '').trim();
  const allExisting = await getAllUnits();
  const dup = allExisting.find((u) => String(u.id) !== String(item.id || '') && u.name.trim().toLowerCase() === name.toLowerCase());
  const targetId = item.id || dup?.id || `unit_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const record: MasterItem = { id: targetId, name, syncStatus: 'pending', updatedAt: Date.now() };
  await idbPut('units', record);
  const allUnits = await getAllUnits();
  const deletedUnits = oldName && oldName.toLowerCase() !== name.toLowerCase() ? [oldName] : [];
  const cloudSynced = await pushMasterToCloud(s, 's05', {
    units: allUnits.map((u) => u.name),
    deletedUnits,
  });
  if (cloudSynced) {
    for (const u of allUnits) {
      u.syncStatus = 'synced';
      await idbPut('units', u);
    }
    record.syncStatus = 'synced';
  }
  return { ok: true, record, cloudSynced };
}

export async function deleteUnitItem(id: string, session?: UserSession | null, fallbackName = '') {
  const s = session || (await getSavedSession());
  if (isCashierRole(s)) return { ok: false, cloudSynced: false };
  const existing = await idbGet<MasterItem>('units', id);
  const targetName = String(existing?.name || fallbackName || '').trim();
  const all = await idbGetAll<MasterItem>('units');
  for (const u of all) {
    if (String(u.id) === String(id) || (targetName && String(u.name || '').trim().toLowerCase() === targetName.toLowerCase())) {
      await idbDelete('units', u.id);
    }
  }
  const remaining = await getAllUnits();
  let cloudSynced = false;
  if (targetName) {
    const delOk = await pushMasterToCloud(s, 's06', { unitName: targetName });
    const listOk = await pushMasterToCloud(s, 's05', {
      units: remaining.map((u) => u.name),
      deletedUnits: [targetName],
    });
    cloudSynced = delOk || listOk;
  }
  return { ok: true, cloudSynced };
}

export async function getAllPayments(): Promise<MasterItem[]> {
  const list = await idbGetAll<MasterItem>('payments');
  const dedup = new Map<string, MasterItem>();
  const toDeleteIds: string[] = [];
  const sorted = [...list].sort((a, b) => (a.createdAt || 999999) - (b.createdAt || 999999));

  for (const p of sorted) {
    const normName = normalizePaymentLabel(p.name);
    if (!normName) continue;
    const key = normName.toLowerCase();
    if (!dedup.has(key)) {
      const fixed = normName !== p.name ? { ...p, name: normName } : p;
      if (fixed !== p) {
        await idbPut('payments', fixed);
      }
      dedup.set(key, fixed);
    } else {
      toDeleteIds.push(p.id);
    }
  }

  for (const delId of toDeleteIds) {
    await idbDelete('payments', delId);
  }

  if (!dedup.has('cash')) {
    const cashItem: MasterItem = {
      id: 'pay_default_cash',
      name: 'Cash',
      syncStatus: 'synced',
      createdAt: 1,
    };
    await idbPut('payments', cashItem);
    dedup.set('cash', cashItem);
  }
  if (!dedup.has('credit')) {
    const creditItem: MasterItem = {
      id: 'pay_default_credit',
      name: 'Credit',
      syncStatus: 'synced',
      createdAt: 2,
    };
    await idbPut('payments', creditItem);
    dedup.set('credit', creditItem);
  }

  return Array.from(dedup.values()).sort((a, b) => {
    const aRank = a.name.toLowerCase() === 'cash' ? 0 : a.name.toLowerCase() === 'credit' ? 1 : 2;
    const bRank = b.name.toLowerCase() === 'cash' ? 0 : b.name.toLowerCase() === 'credit' ? 1 : 2;
    if (aRank !== bRank) return aRank - bRank;
    return (a.createdAt || 999999) - (b.createdAt || 999999);
  });
}

export async function savePaymentItem(item: Partial<MasterItem>, session?: UserSession | null) {
  const s = session || (await getSavedSession());
  if (isCashierRole(s)) return { ok: false, message: 'Cashier အကောင့်ဖြင့် ပြင်ဆင်ခွင့် မရှိပါ' };
  const name = normalizePaymentLabel(item.name);
  if (!name) return { ok: false, message: 'ငွေပေးချေမှုအမည် ဖြည့်ပါ' };
  const prevExisting = item.id ? await idbGet<MasterItem>('payments', item.id) : null;
  if (prevExisting && isProtectedPaymentMethod(prevExisting.name)) {
    return {
      ok: false,
      message: 'Cash နှင့် Credit သည် Default ငွေပေးချေမှု ဖြစ်သောကြောင့် ပြင်ဆင်ခွင့် မရှိပါ',
    };
  }
  if (isProtectedPaymentMethod(name)) {
    return {
      ok: false,
      message: 'Cash နှင့် Credit သည် Default ငွေပေးချေမှုအဖြစ် ပါဝင်ပြီးသား ဖြစ်ပါသည်',
    };
  }
  const oldName = String(prevExisting?.name || '').trim();
  const allExisting = await getAllPayments();
  const dup = allExisting.find((p) => String(p.id) !== String(item.id || '') && p.name.trim().toLowerCase() === name.toLowerCase());
  const targetId = item.id || dup?.id || `pay_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const record: MasterItem = {
    id: targetId,
    name,
    syncStatus: 'pending',
    createdAt: item.createdAt || dup?.createdAt || Date.now(),
  };
  await idbPut('payments', record);
  const allPayments = await getAllPayments();
  const deletedPayments = oldName && oldName.toLowerCase() !== name.toLowerCase() ? [oldName] : [];
  const cloudSynced = await pushMasterToCloud(s, 's07', {
    payments: allPayments.map((p) => ({
      method: p.name,
      amount: 0,
      date: p.createdAt || Date.now(),
    })),
    deletedPayments,
  });
  if (cloudSynced) {
    for (const p of allPayments) {
      p.syncStatus = 'synced';
      await idbPut('payments', p);
    }
    record.syncStatus = 'synced';
  }
  return { ok: true, record, cloudSynced };
}

export async function deletePaymentItem(id: string, session?: UserSession | null, fallbackName = '') {
  const s = session || (await getSavedSession());
  if (isCashierRole(s)) return { ok: false, cloudSynced: false, message: 'Cashier အကောင့်ဖြင့် ဖျက်ခွင့် မရှိပါ' };
  const existing = await idbGet<MasterItem>('payments', id);
  const targetName = String(existing?.name || fallbackName || '').trim();
  if (isProtectedPaymentMethod(targetName)) {
    return {
      ok: false,
      cloudSynced: false,
      message: 'Cash နှင့် Credit သည် Default ငွေပေးချေမှု ဖြစ်သောကြောင့် ဖျက်ခွင့် မရှိပါ',
    };
  }
  const all = await idbGetAll<MasterItem>('payments');
  for (const p of all) {
    if (String(p.id) === String(id) || (targetName && String(p.name || '').trim().toLowerCase() === targetName.toLowerCase())) {
      await idbDelete('payments', p.id);
    }
  }
  const remaining = await getAllPayments();
  let cloudSynced = false;
  if (targetName) {
    const delOk = await pushMasterToCloud(s, 's08', { method: targetName });
    const listOk = await pushMasterToCloud(s, 's07', {
      payments: remaining.map((p) => ({
        method: p.name,
        amount: 0,
        date: p.createdAt || Date.now(),
      })),
      deletedPayments: [targetName],
    });
    cloudSynced = delOk || listOk;
  }
  return { ok: true, cloudSynced };
}

export async function getAllCustomers(): Promise<MasterItem[]> {
  const list = await idbGetAll<MasterItem>('customers');
  return list.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
}

export async function saveCustomerItem(item: Partial<MasterItem>, session?: UserSession | null) {
  const s = session || (await getSavedSession());
  if (isCashierRole(s)) return { ok: false, message: 'Cashier အကောင့်ဖြင့် ပြင်ဆင်ခွင့် မရှိပါ' };
  const name = String(item.name || '').trim();
  if (!name) return { ok: false, message: 'ဈေးဝယ်သူအမည် ဖြည့်ပါ' };
  const numericId = Number(item.numericId || item.id) || Date.now();
  const record: MasterItem = {
    id: item.id || `cust_${numericId}`,
    numericId,
    name,
    phone: String(item.phone || '').trim(),
    address: String(item.address || '').trim(),
    note: String(item.note || '').trim(),
    syncStatus: 'pending',
    updatedAt: Date.now(),
  };
  await idbPut('customers', record);
  const cloudSynced = await pushMasterToCloud(s, 's09', {
    customers: [{ id: record.numericId, name: record.name, phone: record.phone, address: record.address, note: record.note }],
  });
  if (cloudSynced) {
    record.syncStatus = 'synced';
    await idbPut('customers', record);
  }
  return { ok: true, record, cloudSynced };
}

export async function deleteCustomerItem(id: string, session?: UserSession | null, fallbackName = '') {
  const s = session || (await getSavedSession());
  if (isCashierRole(s)) return { ok: false, cloudSynced: false };
  const existing = await idbGet<MasterItem>('customers', id);
  const targetName = String(existing?.name || fallbackName || '').trim();
  const all = await idbGetAll<MasterItem>('customers');
  for (const c of all) {
    if (String(c.id) === String(id) || (targetName && String(c.name || '').trim().toLowerCase() === targetName.toLowerCase())) {
      await idbDelete('customers', c.id);
    }
  }
  const cloudSynced = await pushMasterToCloud(s, 's10', {
    customerName: targetName,
    customerId: existing?.numericId || null,
  });
  return { ok: true, cloudSynced };
}

export async function getAllSuppliers(): Promise<MasterItem[]> {
  const list = await idbGetAll<MasterItem>('suppliers');
  return list.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
}

export async function saveSupplierItem(item: Partial<MasterItem>, session?: UserSession | null) {
  const s = session || (await getSavedSession());
  if (isCashierRole(s)) return { ok: false, message: 'Cashier အကောင့်ဖြင့် ပြင်ဆင်ခွင့် မရှိပါ' };
  const name = String(item.name || '').trim();
  if (!name) return { ok: false, message: 'ကုန်သွင်းသူအမည် ဖြည့်ပါ' };
  const numericId = Number(item.numericId || item.id) || Date.now();
  const record: MasterItem = {
    id: item.id || `sup_${numericId}`,
    numericId,
    name,
    phone: String(item.phone || '').trim(),
    address: String(item.address || '').trim(),
    note: String(item.note || '').trim(),
    syncStatus: 'pending',
    updatedAt: Date.now(),
  };
  await idbPut('suppliers', record);
  const cloudSynced = await pushMasterToCloud(s, 's11', {
    suppliers: [{ id: record.numericId, name: record.name, phone: record.phone, address: record.address, note: record.note }],
  });
  if (cloudSynced) {
    record.syncStatus = 'synced';
    await idbPut('suppliers', record);
  }
  return { ok: true, record, cloudSynced };
}

export async function deleteSupplierItem(id: string, session?: UserSession | null, fallbackName = '') {
  const s = session || (await getSavedSession());
  if (isCashierRole(s)) return { ok: false, cloudSynced: false };
  const existing = await idbGet<MasterItem>('suppliers', id);
  const targetName = String(existing?.name || fallbackName || '').trim();
  const all = await idbGetAll<MasterItem>('suppliers');
  for (const sp of all) {
    if (String(sp.id) === String(id) || (targetName && String(sp.name || '').trim().toLowerCase() === targetName.toLowerCase())) {
      await idbDelete('suppliers', sp.id);
    }
  }
  const cloudSynced = await pushMasterToCloud(s, 's12', {
    supplierName: targetName,
    supplierId: existing?.numericId || null,
  });
  return { ok: true, cloudSynced };
}

export async function getAllBranches(): Promise<MasterItem[]> {
  const list = await idbGetAll<MasterItem>('branches');
  return list.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
}

export async function saveBranchItem(item: Partial<MasterItem>) {
  const name = String(item.name || '').trim();
  if (!name) return { ok: false, message: 'ဆိုင်ခွဲအမည် ဖြည့်ပါ' };
  const record: MasterItem = {
    id: item.id || `br_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name,
    phone: String(item.phone || '').trim(),
    address: String(item.address || '').trim(),
    syncStatus: 'synced',
    updatedAt: Date.now(),
  };
  await idbPut('branches', record);
  return { ok: true, record, cloudSynced: false };
}

export async function deleteBranchItem(id: string) {
  await idbDelete('branches', id);
  return { ok: true, cloudSynced: false };
}

export async function getAllExpenseCategories(): Promise<ExpenseCategory[]> {
  const list = await idbGetAll<ExpenseCategory>('expense_categories');
  return list.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
}

export async function saveExpenseCategoryItem(item: Partial<ExpenseCategory>, session?: UserSession | null) {
  const s = session || (await getSavedSession());
  if (isCashierRole(s)) return { ok: false, message: 'Cashier အကောင့်ဖြင့် ပြင်ဆင်ခွင့် မရှိပါ' };
  const name = String(item.name || '').trim();
  if (!name) return { ok: false, message: 'ခေါင်းစဉ်အမည် ဖြည့်ပါ' };
  const record: ExpenseCategory = {
    id: item.id || `ec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name,
    iconName: String(item.iconName || 'ShoppingCart'),
    syncStatus: 'pending',
    updatedAt: Date.now(),
  };
  await idbPut('expense_categories', record);
  const cloudSynced = await pushMasterToCloud(s, 's13', {
    expenseCategories: [{ name: record.name, iconName: record.iconName }],
  });
  if (cloudSynced) {
    record.syncStatus = 'synced';
    await idbPut('expense_categories', record);
  }
  return { ok: true, record, cloudSynced };
}

export async function deleteExpenseCategoryItem(id: string, session?: UserSession | null, fallbackName = '') {
  const s = session || (await getSavedSession());
  if (isCashierRole(s)) return { ok: false, cloudSynced: false };
  const existing = await idbGet<ExpenseCategory>('expense_categories', id);
  const targetName = String(existing?.name || fallbackName || '').trim();
  const all = await idbGetAll<ExpenseCategory>('expense_categories');
  for (const ec of all) {
    if (String(ec.id) === String(id) || (targetName && String(ec.name || '').trim().toLowerCase() === targetName.toLowerCase())) {
      await idbDelete('expense_categories', ec.id);
    }
  }
  const cloudSynced = await pushMasterToCloud(s, 's13', {
    deletedExpenseCategories: targetName ? [targetName] : [],
  });
  return { ok: true, cloudSynced };
}

export async function syncAllMasterStores(session?: UserSession | null): Promise<number> {
  const s = session || (await getSavedSession());
  if (!s?.authToken || !navigator.onLine || isCashierRole(s)) return 0;

  let syncedCount = 0;
  const allGroups = await getAllGroups();
  const pendingGroups = allGroups.filter((x) => x.syncStatus !== 'synced');
  if (pendingGroups.length > 0 && (await pushMasterToCloud(s, 's03', { groups: allGroups.map((g) => g.name) }))) {
    for (const g of pendingGroups) {
      g.syncStatus = 'synced';
      await idbPut('groups', g);
    }
    syncedCount += pendingGroups.length;
  }

  const allUnits = await getAllUnits();
  const pendingUnits = allUnits.filter((x) => x.syncStatus !== 'synced');
  if (pendingUnits.length > 0 && (await pushMasterToCloud(s, 's05', { units: allUnits.map((u) => u.name) }))) {
    for (const u of pendingUnits) {
      u.syncStatus = 'synced';
      await idbPut('units', u);
    }
    syncedCount += pendingUnits.length;
  }

  const allPayments = await getAllPayments();
  const pendingPayments = allPayments.filter((x) => x.syncStatus !== 'synced');
  if (
    pendingPayments.length > 0 &&
    (await pushMasterToCloud(s, 's07', {
      payments: allPayments.map((p) => ({ method: p.name, amount: 0, date: p.createdAt || Date.now() })),
    }))
  ) {
    for (const p of pendingPayments) {
      p.syncStatus = 'synced';
      await idbPut('payments', p);
    }
    syncedCount += pendingPayments.length;
  }

  const customers = (await idbGetAll<MasterItem>('customers')).filter((x) => x.syncStatus !== 'synced');
  if (
    customers.length > 0 &&
    (await pushMasterToCloud(s, 's09', {
      customers: customers.map((c) => ({
        id: c.numericId || 0,
        name: c.name,
        phone: c.phone || '',
        address: c.address || '',
        note: c.note || '',
      })),
    }))
  ) {
    for (const c of customers) {
      c.syncStatus = 'synced';
      await idbPut('customers', c);
    }
    syncedCount += customers.length;
  }

  const suppliers = (await idbGetAll<MasterItem>('suppliers')).filter((x) => x.syncStatus !== 'synced');
  if (
    suppliers.length > 0 &&
    (await pushMasterToCloud(s, 's11', {
      suppliers: suppliers.map((sp) => ({
        id: sp.numericId || 0,
        name: sp.name,
        phone: sp.phone || '',
        address: sp.address || '',
        note: sp.note || '',
      })),
    }))
  ) {
    for (const sp of suppliers) {
      sp.syncStatus = 'synced';
      await idbPut('suppliers', sp);
    }
    syncedCount += suppliers.length;
  }

  const expCats = (await idbGetAll<ExpenseCategory>('expense_categories')).filter((x) => x.syncStatus !== 'synced');
  if (
    expCats.length > 0 &&
    (await pushMasterToCloud(s, 's13', {
      expenseCategories: expCats.map((ec) => ({ name: ec.name, iconName: ec.iconName || 'ShoppingCart' })),
    }))
  ) {
    for (const ec of expCats) {
      ec.syncStatus = 'synced';
      await idbPut('expense_categories', ec);
    }
    syncedCount += expCats.length;
  }

  const pendingStockAdj = (await idbGetAll<StockAdjustment>('stock_adjustments')).filter((x) => x.syncStatus !== 'synced');
  if (
    pendingStockAdj.length > 0 &&
    (await pushMasterToCloud(s, 's15', { stockAdjustments: pendingStockAdj }))
  ) {
    for (const sa of pendingStockAdj) {
      sa.syncStatus = 'synced';
      await idbPut('stock_adjustments', sa);
    }
    syncedCount += pendingStockAdj.length;
  }

  return syncedCount;
}

export async function getCachedProducts(): Promise<Product[]> {
  const all = await idbGetAll<Product>('products');
  return all.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
}

function isCashierRole(session?: UserSession | null): boolean {
  return String(session?.role || '').toUpperCase() === 'CASHIER';
}

export async function saveProductItem({
  session,
  existingProduct,
  formValues,
}: {
  session: UserSession;
  existingProduct?: Product | null;
  formValues: {
    name: string;
    groupName: string;
    barcode: string;
    unit: string;
    purchasePrice: number;
    sellingPrice: number;
    quantity: number;
    alertQuantity: number;
    trackStock: boolean;
    expireDate: number;
    expireAlertDays: number;
    imageUri: string;
    unitPrices: UnitTier[];
  };
}) {
  if (isCashierRole(session)) {
    return { ok: false, message: 'Cashier အကောင့်ဖြင့် ကုန်ပစ္စည်း ပြင်ဆင်ခွင့် မရှိပါ' };
  }
  const name = String(formValues.name || '').trim();
  if (!name) return { ok: false, message: 'ပစ္စည်းအမည် ဖြည့်ပါ' };

  const purchasePrice = Number(formValues.purchasePrice) || 0;
  const sellingPrice = Number(formValues.sellingPrice) || 0;
  const quantity = Number(formValues.quantity) || 0;
  const alertQuantity = Number(formValues.alertQuantity) || 0;
  const expireDate = Number(formValues.expireDate) || 0;
  const expireAlertDays = formValues.expireAlertDays !== undefined ? Number(formValues.expireAlertDays) || 0 : 30;
  const baseUnit = String(formValues.unit || 'Pc').trim() || 'Pc';
  const groupName = String(formValues.groupName || '').trim();

  if (groupName) {
    const existingGroups = await getAllGroups();
    if (!existingGroups.some((g) => g.name.toLowerCase() === groupName.toLowerCase())) {
      await saveGroupItem({ name: groupName }, session);
    }
  }

  const cleanUnits: UnitTier[] = [];
  for (const u of formValues.unitPrices || []) {
    const uName = String(u.unitName || '').trim();
    const factor = Math.max(1, parseInt(String(u.conversionFactor || 1), 10) || 1);
    if (!uName || factor <= 1) continue;
    cleanUnits.push({
      unitName: uName,
      conversionFactor: factor,
      purchasePrice: Number(u.purchasePrice) > 0 ? Number(u.purchasePrice) : purchasePrice * factor,
      sellingPrice: Number(u.sellingPrice) > 0 ? Number(u.sellingPrice) : sellingPrice * factor,
    });
  }

  const isEdit = Boolean(existingProduct);
  const id = existingProduct?.id || existingProduct?.product_id || Date.now();
  const productKey = existingProduct?.productKey || String(id);

  let finalImageUri = String(formValues.imageUri !== undefined ? formValues.imageUri : existingProduct?.imageUri || '').trim();
  const previousImageUri = existingProduct?.imageUri || '';

  if (previousImageUri && !finalImageUri && !previousImageUri.startsWith('data:')) {
    await deleteProductImageFromCloud(session, previousImageUri, id, name);
  } else if (finalImageUri.startsWith('data:') && session?.authToken && navigator.onLine) {
    const upRes = await uploadProductImageToCloud(session, finalImageUri, previousImageUri, id, name);
    if (upRes.ok && upRes.imageUri) {
      finalImageUri = upRes.imageUri;
    }
  }

  const productObj: Product = {
    productKey,
    id,
    product_id: id,
    name,
    groupName,
    barcode: String(formValues.barcode || '').trim(),
    unit: baseUnit,
    purchasePrice,
    sellingPrice,
    quantity,
    alertQuantity,
    trackStock: formValues.trackStock !== false,
    expireDate,
    expireAlertDays,
    imageUri: finalImageUri,
    unitPrices: cleanUnits,
    updatedAt: Date.now(),
  };

  await idbPut('products', productObj);

  let cloudSynced = false;
  let cloudMessage = '';
  if (session?.authToken && navigator.onLine) {
    try {
      const { statusCode, data } = await apiFetch(
        's16',
        {
          payload: {
            userPhone: session.phoneNo,
            products: [
              {
                id: productObj.id,
                name: productObj.name,
                groupName: productObj.groupName,
                purchasePrice: productObj.purchasePrice,
                sellingPrice: productObj.sellingPrice,
                unit: productObj.unit,
                trackStock: productObj.trackStock,
                barcode: productObj.barcode,
                quantity: productObj.quantity,
                alertQuantity: productObj.alertQuantity,
                imageUri: productObj.imageUri.startsWith('data:') ? '' : productObj.imageUri,
                expireDate: productObj.expireDate,
                expireAlertDays: productObj.expireAlertDays,
                unitPrices: productObj.unitPrices,
                isManualStockAdjustment: true,
              },
            ],
          },
        },
        session
      );
      if (statusCode === 200 && data.success) {
        cloudSynced = true;
      } else {
        cloudMessage = data.message || `Server error (${statusCode})`;
      }
    } catch (err: unknown) {
      cloudMessage = err instanceof Error ? err.message : 'Offline';
    }
  }

  return { ok: true, isEdit, product: productObj, cloudSynced, cloudMessage };
}

export async function deleteProductItem({ session, product }: { session: UserSession; product: Product }) {
  if (isCashierRole(session)) {
    return { ok: false, cloudSynced: false, cloudMessage: 'Cashier အကောင့်ဖြင့် ဖျက်ခွင့် မရှိပါ' };
  }
  await idbDelete('products', product.productKey);
  let cloudSynced = false;
  let cloudMessage = '';
  if (session?.authToken && navigator.onLine) {
    try {
      const { statusCode, data } = await apiFetch(
        's17',
        {
          payload: {
            userPhone: session.phoneNo,
            productId: product.id || product.product_id || null,
            productName: product.name,
          },
        },
        session
      );
      if (statusCode === 200 && data.success) {
        cloudSynced = true;
      } else {
        cloudMessage = data.message || `Server error (${statusCode})`;
      }
    } catch (err: unknown) {
      cloudMessage = err instanceof Error ? err.message : 'Offline';
    }
  }
  return { ok: true, cloudSynced, cloudMessage };
}

export async function getAllStockAdjustments(): Promise<StockAdjustment[]> {
  const list = await idbGetAll<StockAdjustment>('stock_adjustments');
  return list.sort((a, b) => (Number(b.timestamp) || 0) - (Number(a.timestamp) || 0));
}

export async function adjustProductStock({
  session,
  product,
  adjustmentType,
  quantity,
  reasonTitle,
  description = '',
}: {
  session: UserSession;
  product: Product;
  adjustmentType: 'STOCK_IN' | 'STOCK_OUT';
  quantity: number;
  reasonTitle: string;
  description?: string;
}) {
  if (isCashierRole(session)) {
    return { ok: false, message: 'Cashier အကောင့်ဖြင့် လက်ကျန်ပြင်ဆင်ခွင့် မရှိပါ' };
  }
  const delta = Number(quantity) || 0;
  if (delta <= 0) return { ok: false, message: 'အရေအတွက် 0 ထက်ကြီးရပါမည်' };

  const beforeQty = Number(product.quantity) || 0;
  if (adjustmentType === 'STOCK_OUT' && delta > beforeQty) {
    return {
      ok: false,
      message: `လက်ရှိလက်ကျန် (${beforeQty} ${product.unit || 'Pc'}) ထက် ကျော်လွန်၍ Stock Out မလုပ်နိုင်ပါ`,
    };
  }

  const afterQty = adjustmentType === 'STOCK_IN' ? beforeQty + delta : Math.max(0, beforeQty - delta);
  const ts = Date.now();
  const adjustedBy = session?.username || session?.phoneNo || 'Admin';

  const updatedProduct: Product = { ...product, quantity: afterQty, updatedAt: ts };
  await idbPut('products', updatedProduct);

  const adjRecord: StockAdjustment = {
    id: `ADJ-${ts}-${Math.random().toString(36).slice(2, 6)}`,
    productId: Number(product.id) || 0,
    productName: product.name,
    adjustmentType: adjustmentType === 'STOCK_IN' ? 'STOCK_IN' : 'STOCK_OUT',
    reasonTitle: String(reasonTitle || (adjustmentType === 'STOCK_IN' ? 'Stock In' : 'Stock Out')).trim(),
    description: String(description || '').trim(),
    quantity: delta,
    beforeQuantity: beforeQty,
    afterQuantity: afterQty,
    timestamp: ts,
    adjustedBy,
    syncStatus: 'pending',
  };
  await idbPut('stock_adjustments', adjRecord);

  let cloudSynced = false;
  if (session?.authToken && navigator.onLine) {
    const { statusCode, data } = await apiFetch(
      's18',
      {
        payload: {
          userPhone: session.phoneNo,
          productId: adjRecord.productId,
          productName: adjRecord.productName,
          newQuantity: afterQty,
          newAlertQuantity: updatedProduct.alertQuantity || 0,
          adjustmentType: adjRecord.adjustmentType,
          reasonTitle: adjRecord.reasonTitle,
          description: adjRecord.description,
          deltaQuantity: delta,
          beforeQuantity: beforeQty,
          afterQuantity: afterQty,
          timestamp: ts,
          adjustedBy,
        },
      },
      session
    );
    if (statusCode === 200 && data.success) {
      adjRecord.syncStatus = 'synced';
      await idbPut('stock_adjustments', adjRecord);
      cloudSynced = true;
    }
  }

  return { ok: true, product: updatedProduct, adjustment: adjRecord, cloudSynced };
}

export async function createOfflinePosOrder({
  session,
  cartItems,
  paymentMethod = 'CASH',
  customerName = 'Not Register',
  discount = 0,
  fee = 0,
  paidAmount = null,
  note = '',
  isPurchase = false,
}: {
  session: UserSession;
  cartItems: CartItem[];
  paymentMethod?: string;
  customerName?: string;
  discount?: number;
  fee?: number;
  paidAmount?: number | string | null;
  note?: string;
  isPurchase?: boolean;
}) {
  if (isPurchase && isCashierRole(session)) {
    return { ok: false, message: 'Cashier အကောင့်ဖြင့် အဝယ်စာရင်း သွင်းခွင့် မရှိပါ' };
  }
  if (!Array.isArray(cartItems) || cartItems.length === 0) {
    return { ok: false, message: 'Cart ထဲ ပစ္စည်းမရှိပါ' };
  }

  const allProds = await idbGetAll<Product>('products');
  if (!isPurchase) {
    const requestedUnitsByKey = new Map<string, { product: Product; units: number }>();
    for (const c of cartItems) {
      const found = allProds.find((p) => String(p.id) === String(c.productId) || p.name === c.productName);
      if (found && found.trackStock !== false) {
        const key = String(found.id);
        const units = (Number(c.quantity) || 1) * Math.max(1, Number(c.conversionFactor) || 1);
        const prev = requestedUnitsByKey.get(key);
        requestedUnitsByKey.set(key, { product: found, units: (prev?.units || 0) + units });
      }
    }
    for (const { product, units } of requestedUnitsByKey.values()) {
      const avail = Number(product.quantity) || 0;
      if (avail <= 0) {
        return { ok: false, message: `"${product.name}" ပစ္စည်းကုန်နေပါသည် (Stock 0)` };
      }
      if (units > avail) {
        return {
          ok: false,
          message: `"${product.name}" လက်ကျန် Stock (${avail} ${product.unit || 'Pc'}) သာ ကျန်ရှိပါသည်`,
        };
      }
    }
  }

  const nowDate = new Date();
  const now = nowDate.getTime();
  const receiptNo = generateRoleReceiptNo(session?.role || 'ADMIN', nowDate, isPurchase);
  const subTotal = cartItems.reduce((sum, it) => sum + (Number(it.lineTotal) || 0), 0);
  const discNum = Math.max(0, Number(discount) || 0);
  const feeNum = Math.max(0, Number(fee) || 0);
  const totalAmount = Math.max(0, subTotal - discNum + feeNum);
  const totalItems = cartItems.reduce((sum, it) => sum + (Number(it.quantity) || 1), 0);

  const isCreditMethod = String(paymentMethod || '').trim().toUpperCase() === 'CREDIT';
  const paid =
    paidAmount !== null && paidAmount !== undefined && paidAmount !== ''
      ? Math.max(0, Number(paidAmount) || 0)
      : isCreditMethod
        ? 0
        : totalAmount;

  const changeAmount = Math.max(0, paid - totalAmount);
  const balanceAmount = Math.max(0, totalAmount - paid);

  const orderRecord: OrderRecord = {
    clientOrderId: receiptNo,
    syncStatus: 'pending',
    createdAt: now,
    voucher: {
      receiptNo,
      timestamp: now,
      cashierName: session?.username || 'Cashier',
      totalAmount,
      totalItems,
      customerName: customerName || 'Not Register',
      paymentMethod: paymentMethod || 'CASH',
      isCompleted: true,
      isPurchase: Boolean(isPurchase),
      isDeleted: false,
      paidAmount: paid,
      changeAmount,
      balanceAmount,
      discount: discNum,
      fee: feeNum,
      note: String(note || '').trim(),
    },
    items: cartItems.map((c) => ({
      productId: Number(c.productId) || 0,
      productName: c.productName || '',
      quantity: Number(c.quantity) || 1,
      purchasePrice: Number(c.purchasePrice) || 0,
      sellingPrice: Number(c.sellingPrice) || 0,
      lineTotal:
        Number(c.lineTotal) ||
        (Number(c.quantity) || 1) * (Number(isPurchase ? c.purchasePrice : c.sellingPrice) || 0),
      unitName: c.unitName || '',
      conversionFactor: Math.max(1, Number(c.conversionFactor) || 1),
    })),
  };

  await idbPut('orders', orderRecord);

  for (const c of cartItems) {
    const found = allProds.find((p) => String(p.id) === String(c.productId) || p.name === c.productName);
    if (found && found.trackStock !== false) {
      const deltaUnits = (Number(c.quantity) || 1) * Math.max(1, Number(c.conversionFactor) || 1);
      found.quantity = isPurchase
        ? (Number(found.quantity) || 0) + deltaUnits
        : Math.max(0, (Number(found.quantity) || 0) - deltaUnits);
      await idbPut('products', found);
    }
  }

  return { ok: true, order: orderRecord };
}

export async function repayVoucherDebt({
  session,
  order,
  repayAmount,
}: {
  session: UserSession;
  order: OrderRecord;
  repayAmount: number;
}) {
  if (isCashierRole(session)) {
    return { ok: false, message: 'Cashier အကောင့်ဖြင့် အကြွေးဆပ်ခွင့် မရှိပါ' };
  }
  const v = order.voucher;
  const currentBal = Math.max(0, Number(v.balanceAmount) || 0);
  const amt = Number(repayAmount) || 0;
  if (amt <= 0 || currentBal <= 0) {
    return { ok: false, message: 'ပေးချေမည့် ငွေပမာဏ မှန်ကန်စွာ ထည့်ပါ' };
  }

  const actualRepay = Math.min(amt, currentBal);
  const newBalance = Math.max(0, currentBal - actualRepay);
  const newPaid = (Number(v.paidAmount) || 0) + actualRepay;

  const d = new Date();
  const todayStr = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
  const appendNote = `ငွေဆပ်: ${actualRepay.toLocaleString()} Ks (${todayStr})\nကျန်ငွေ: ${newBalance.toLocaleString()} Ks`;
  const nextNote = v.note ? `${v.note}\n-------------------------\n${appendNote}` : appendNote;

  const updatedOrder: OrderRecord = {
    ...order,
    syncStatus: 'pending',
    voucher: {
      ...v,
      paidAmount: newPaid,
      balanceAmount: newBalance,
      note: nextNote,
    },
  };

  await idbPut('orders', updatedOrder);

  let cloudSynced = false;
  if (session?.authToken && navigator.onLine) {
    const { statusCode, data } = await apiFetch(
      's19',
      {
        payload: {
          userPhone: session.phoneNo,
          voucher: updatedOrder.voucher,
          items: updatedOrder.items || [],
        },
      },
      session
    );
    if (statusCode === 200 && data.success) {
      updatedOrder.syncStatus = 'synced';
      await idbPut('orders', updatedOrder);
      cloudSynced = true;
    }
  }

  return { ok: true, order: updatedOrder, actualRepay, newBalance, cloudSynced };
}

export async function updatePosOrderRecord({
  session,
  existingOrder,
  items,
  customerName,
  paymentMethod,
  discount = 0,
  fee = null,
  paidAmount = null,
  note = '',
}: {
  session: UserSession;
  existingOrder: OrderRecord;
  items: CartItem[];
  customerName: string;
  paymentMethod: string;
  discount?: number;
  fee?: number | null;
  paidAmount?: number | string | null;
  note?: string;
}) {
  if (isCashierRole(session)) {
    return { ok: false, message: 'Cashier အကောင့်ဖြင့် ပြေစာပြင်ဆင်ခွင့် မရှိပါ' };
  }
  const isPurchase = Boolean(existingOrder.voucher?.isPurchase);
  const cleanItems: VoucherItemRecord[] = (Array.isArray(items) ? items : [])
    .filter((it) => String(it.productName || '').trim() && (Number(it.quantity) || 0) > 0)
    .map((it) => {
      const qty = Number(it.quantity) || 1;
      const sell = Number(it.sellingPrice) || 0;
      const buy = Number(it.purchasePrice) || 0;
      const unitPrice = isPurchase ? buy : sell;
      return {
        productId: Number(it.productId) || 0,
        productName: String(it.productName).trim(),
        quantity: qty,
        purchasePrice: buy,
        sellingPrice: sell,
        lineTotal: qty * unitPrice,
        unitName: String(it.unitName || '').trim(),
        conversionFactor: Math.max(1, Number(it.conversionFactor) || 1),
      };
    });

  if (cleanItems.length === 0) {
    return { ok: false, message: 'ပြေစာထဲတွင် အနည်းဆုံး ပစ္စည်း ၁ မျိုး ရှိရပါမည်' };
  }

  const subTotal = cleanItems.reduce((sum, it) => sum + it.lineTotal, 0);
  const discNum = Math.max(0, Number(discount) || 0);
  const feeNum = fee !== null && fee !== undefined ? Math.max(0, Number(fee) || 0) : Math.max(0, Number(existingOrder.voucher?.fee) || 0);
  const grandTotal = Math.max(0, subTotal - discNum + feeNum);
  const totalItems = cleanItems.reduce((sum, it) => sum + it.quantity, 0);
  const rNo = existingOrder.voucher?.receiptNo || existingOrder.clientOrderId;

  const finalPaymentMethod = String(paymentMethod || existingOrder.voucher?.paymentMethod || 'CASH').trim();
  const isCredit = finalPaymentMethod.toUpperCase() === 'CREDIT';
  const prevPaid = Number(existingOrder.voucher?.paidAmount) || 0;
  let paidAmt: number;
  if (paidAmount !== null && paidAmount !== undefined && paidAmount !== '') {
    paidAmt = Math.max(0, Number(paidAmount) || 0);
  } else {
    paidAmt = isCredit ? Math.min(prevPaid, grandTotal) : grandTotal;
  }
  const changeAmt = Math.max(0, paidAmt - grandTotal);
  const balAmt = Math.max(0, grandTotal - paidAmt);

  const updatedOrder: OrderRecord = {
    ...existingOrder,
    clientOrderId: rNo,
    syncStatus: 'pending',
    voucher: {
      ...existingOrder.voucher,
      receiptNo: rNo,
      customerName: String(customerName || existingOrder.voucher?.customerName || 'Not Register').trim(),
      paymentMethod: finalPaymentMethod,
      totalAmount: grandTotal,
      paidAmount: paidAmt,
      changeAmount: changeAmt,
      balanceAmount: balAmt,
      totalItems,
      discount: discNum,
      fee: feeNum,
      note: String(note || '').trim(),
      isDeleted: false,
    },
    items: cleanItems,
  };

  await idbPut('orders', updatedOrder);

  const allProds = await idbGetAll<Product>('products');
  const oldItems = Array.isArray(existingOrder.items) ? existingOrder.items : [];
  for (const oldIt of oldItems) {
    const found = allProds.find(
      (p) =>
        String(p.id) === String(oldIt.productId) ||
        String(p.name || '').trim().toLowerCase() === String(oldIt.productName || '').trim().toLowerCase()
    );
    if (found && found.trackStock !== false) {
      const units = (Number(oldIt.quantity) || 0) * Math.max(1, Number(oldIt.conversionFactor) || 1);
      found.quantity = isPurchase ? Math.max(0, (Number(found.quantity) || 0) - units) : (Number(found.quantity) || 0) + units;
    }
  }
  for (const newIt of cleanItems) {
    const found = allProds.find(
      (p) =>
        String(p.id) === String(newIt.productId) ||
        String(p.name || '').trim().toLowerCase() === String(newIt.productName || '').trim().toLowerCase()
    );
    if (found && found.trackStock !== false) {
      const units = (Number(newIt.quantity) || 0) * Math.max(1, Number(newIt.conversionFactor) || 1);
      found.quantity = isPurchase ? (Number(found.quantity) || 0) + units : Math.max(0, (Number(found.quantity) || 0) - units);
      await idbPut('products', found);
    }
  }
  for (const oldIt of oldItems) {
    const found = allProds.find(
      (p) =>
        String(p.id) === String(oldIt.productId) ||
        String(p.name || '').trim().toLowerCase() === String(oldIt.productName || '').trim().toLowerCase()
    );
    if (found && found.trackStock !== false) {
      await idbPut('products', found);
    }
  }

  let cloudSynced = false;
  if (session?.authToken && navigator.onLine) {
    try {
      const { statusCode, data } = await apiFetch(
        's20',
        {
          payload: {
            userPhone: session.phoneNo,
            vouchers: [{ voucher: updatedOrder.voucher, items: updatedOrder.items }],
          },
        },
        session
      );
      if (statusCode === 200 && data.success) {
        updatedOrder.syncStatus = 'synced';
        await idbPut('orders', updatedOrder);
        cloudSynced = true;
      }
    } catch {
      // keep pending
    }
  }

  return { ok: true, order: updatedOrder, cloudSynced };
}

export async function deletePosOrderRecord({ session, order }: { session: UserSession; order: OrderRecord }) {
  if (isCashierRole(session)) {
    return { ok: false, cloudSynced: false };
  }
  const rNo = order.voucher?.receiptNo || order.clientOrderId;
  await idbDelete('orders', order.clientOrderId);

  let cloudSynced = false;
  if (session?.authToken && navigator.onLine) {
    try {
      const { statusCode } = await apiFetch(
        's21',
        {
          payload: {
            userPhone: session.phoneNo,
            receiptNo: rNo,
            voucherId: order.voucher?.id || null,
          },
        },
        session
      );
      if (statusCode === 200) cloudSynced = true;
    } catch {
      // ignore
    }
  }
  return { ok: true, cloudSynced };
}

export async function fetchSingleVoucherDetailsFromServer(
  session: UserSession,
  receiptNo: string
): Promise<VoucherItemRecord[] | null> {
  if (!session?.authToken || !navigator.onLine || !receiptNo) return null;
  try {
    const { statusCode, data } = await apiFetch<Record<string, unknown>>(
      's22',
      {
        payload: { userPhone: session.phoneNo },
      },
      session
    );
    if (statusCode !== 200 || !data.success || !Array.isArray(data.vouchers)) return null;

    const globalPool = [
      ...(Array.isArray(data.voucherItems) ? (data.voucherItems as Record<string, unknown>[]) : []),
      ...(Array.isArray(data.voucher_items) ? (data.voucher_items as Record<string, unknown>[]) : []),
      ...(Array.isArray(data.items) ? (data.items as Record<string, unknown>[]) : []),
    ];

    for (const vWrap of data.vouchers as Record<string, unknown>[]) {
      const v = (vWrap.voucher as Record<string, unknown>) || vWrap;
      const rNo = String(v.receiptNo || v.receipt_no || '').trim();
      if (rNo === String(receiptNo).trim()) {
        return normalizeVoucherItemsArray(vWrap, v, globalPool);
      }
    }
  } catch {
    // ignore
  }
  return null;
}

export async function getPendingOrders(): Promise<OrderRecord[]> {
  const all = await idbGetAll<OrderRecord>('orders');
  return all.filter((o) => o.syncStatus !== 'synced' && !isDeletedVoucherRecord(o.voucher as unknown as Record<string, unknown>));
}

export async function getAllOrdersHistory(): Promise<OrderRecord[]> {
  const all = await idbGetAll<OrderRecord>('orders');
  return all
    .filter(
      (o) =>
        !isDeletedVoucherRecord(o as unknown as Record<string, unknown>) &&
        !isDeletedVoucherRecord(o.voucher as unknown as Record<string, unknown>)
    )
    .sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
}

export async function syncPendingOrders(session: UserSession) {
  if (!session?.authToken || !navigator.onLine) return { ok: false, syncedCount: 0 };
  const pending = await getPendingOrders();
  if (pending.length === 0) return { ok: true, syncedCount: 0 };

  const { statusCode, data } = await apiFetch(
    's20',
    {
      payload: {
        userPhone: session.phoneNo,
        vouchers: pending.map((o) => ({ voucher: o.voucher, items: o.items })),
      },
    },
    session
  );

  if (statusCode === 200 && data.success) {
    for (const o of pending) {
      o.syncStatus = 'synced';
      await idbPut('orders', o);
    }
    return { ok: true, syncedCount: pending.length };
  }
  return { ok: false, syncedCount: 0, message: data.message || 'Sync failed' };
}

export async function getAllExpenses(): Promise<ExpenseRecord[]> {
  const all = await idbGetAll<ExpenseRecord>('expenses');
  return all.sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
}

export async function saveExpenseRecord({
  session,
  existingExpense = null,
  title,
  category,
  amount,
  paymentMethod,
  dateStr,
  note,
}: {
  session: UserSession;
  existingExpense?: ExpenseRecord | null;
  title: string;
  category: string;
  amount: number;
  paymentMethod: string;
  dateStr?: string;
  note?: string;
}) {
  if (isCashierRole(session)) {
    return { ok: false, message: 'Cashier အကောင့်ဖြင့် အသုံးစရိတ် သွင်းခွင့် မရှိပါ' };
  }
  const cleanTitle = String(title || '').trim();
  const numAmount = Number(amount) || 0;
  if (!cleanTitle || numAmount <= 0) {
    return { ok: false, message: 'အကြောင်းအရာနှင့် ငွေပမာဏ မှန်ကန်စွာ ဖြည့်ပါ' };
  }

  const ts = existingExpense?.createdAt || (dateStr ? new Date(dateStr).getTime() || Date.now() : Date.now());
  const d = new Date(ts);
  const dateString = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
  const timeString = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

  const expense: ExpenseRecord = {
    expenseId: existingExpense?.expenseId || `EXP-${ts}-${Math.random().toString(36).slice(2, 6)}`,
    title: cleanTitle,
    category: String(category || 'အထွေထွေ').trim(),
    amount: numAmount,
    paymentMethod: String(paymentMethod || 'CASH').trim(),
    note: String(note || '').trim(),
    cashierName: existingExpense?.cashierName || session?.username || 'Admin',
    createdAt: ts,
    dateString,
    timeString,
    syncStatus: 'pending',
  };

  await idbPut('expenses', expense);

  if (expense.category) {
    const cats = await getAllExpenseCategories();
    if (!cats.some((c) => c.name.toLowerCase() === expense.category.toLowerCase())) {
      await saveExpenseCategoryItem({ name: expense.category, iconName: 'ShoppingCart' }, session);
    }
  }

  let cloudSynced = false;
  if (session?.authToken && navigator.onLine) {
    const sRes = await syncExpensesToServer(session).catch(() => ({ ok: false }));
    cloudSynced = Boolean(sRes?.ok);
    if (cloudSynced) expense.syncStatus = 'synced';
  }

  return { ok: true, expense, cloudSynced };
}

export async function deleteExpenseRecord({ session, expense }: { session: UserSession; expense: ExpenseRecord }) {
  if (isCashierRole(session)) {
    return { ok: false, cloudSynced: false };
  }
  await idbDelete('expenses', expense.expenseId);
  let cloudSynced = false;
  if (session?.authToken && navigator.onLine && expense.createdAt) {
    const { statusCode, data } = await apiFetch(
      's14',
      {
        payload: {
          userPhone: session.phoneNo,
          timestamp: Number(expense.createdAt),
        },
      },
      session
    );
    cloudSynced = statusCode === 200 && !!data.success;
  }
  return { ok: true, cloudSynced };
}

export async function syncExpensesToServer(session: UserSession) {
  if (!session?.authToken || !navigator.onLine) return { ok: false, syncedCount: 0 };
  const all = await idbGetAll<ExpenseRecord>('expenses');
  const pending = all.filter((e) => e.syncStatus !== 'synced');
  if (pending.length === 0) return { ok: true, syncedCount: 0 };

  const { statusCode, data } = await apiFetch(
    's13',
    {
      payload: {
        userPhone: session.phoneNo,
        expenses: pending.map((e) => ({
          categoryName: e.category || e.title,
          description: e.title,
          amount: e.amount,
          paymentMethod: e.paymentMethod || 'CASH',
          note: e.note || '',
          timestamp: e.createdAt,
          dateString: e.dateString || '',
          timeString: e.timeString || '',
        })),
      },
    },
    session
  );

  if (statusCode === 200 && data.success) {
    for (const e of pending) {
      e.syncStatus = 'synced';
      await idbPut('expenses', e);
    }
    return { ok: true, syncedCount: pending.length };
  }
  return { ok: false, syncedCount: 0 };
}

function extractServerMasterList(data: Record<string, unknown>, keys: string[]): unknown[] {
  for (const k of keys) {
    if (Array.isArray(data?.[k])) return data[k] as unknown[];
  }
  return [];
}

export async function pullProductsFromServer(session: UserSession) {
  if (!session?.authToken) return { ok: false, message: 'Login ဝင်ရန် လိုအပ်ပါသည်' };

  const { statusCode, data } = await apiFetch<Record<string, unknown>>(
    's22',
    {
      payload: { userPhone: session.phoneNo },
    },
    session,
    20000
  );

  if (statusCode !== 200 || !data.success) {
    return { ok: false, message: String(data.message || `Server error (${statusCode})`) };
  }

  const hasAnyKey = (obj: Record<string, unknown>, keys: string[]) => keys.some((k) => Array.isArray(obj?.[k]));
  const normDeletedSet = (arr: unknown) =>
    new Set((Array.isArray(arr) ? arr : []).map((x) => String(x || '').trim().toLowerCase()).filter(Boolean));

  if (hasAnyKey(data, ['groups', 'categories', 'productGroups', 'product_groups'])) {
    const srvGroups = extractServerMasterList(data, ['groups', 'categories', 'productGroups', 'product_groups']);
    const delGroups = normDeletedSet(data.deletedGroups);
    const srvGroupNames = new Set(
      srvGroups
        .map((item) =>
          (typeof item === 'string'
            ? item
            : String((item as Record<string, unknown>)?.name || (item as Record<string, unknown>)?.groupName || '')
          )
            .trim()
            .toLowerCase()
        )
        .filter(Boolean)
    );
    const pendingG = (await idbGetAll<MasterItem>('groups')).filter((x) => {
      const n = String(x.name || '').trim().toLowerCase();
      return x.syncStatus !== 'synced' && n && !delGroups.has(n) && !srvGroupNames.has(n);
    });
    await idbClear('groups');
    for (const pg of pendingG) await idbPut('groups', pg);
    for (const item of srvGroups) {
      const obj = item as Record<string, unknown>;
      const name = typeof item === 'string' ? item.trim() : String(obj.name || obj.groupName || '').trim();
      if (!name || delGroups.has(name.toLowerCase())) continue;
      await idbPut('groups', {
        id: typeof item === 'object' && obj.id ? String(obj.id) : `grp_srv_${name}`,
        name,
        syncStatus: 'synced',
        updatedAt: Date.now(),
      });
    }
  }

  if (hasAnyKey(data, ['units', 'productUnits', 'product_units'])) {
    const srvUnits = extractServerMasterList(data, ['units', 'productUnits', 'product_units']);
    const delUnits = normDeletedSet(data.deletedUnits);
    const srvUnitNames = new Set(
      srvUnits
        .map((item) =>
          (typeof item === 'string'
            ? item
            : String((item as Record<string, unknown>)?.name || (item as Record<string, unknown>)?.unitName || '')
          )
            .trim()
            .toLowerCase()
        )
        .filter(Boolean)
    );
    const pendingU = (await idbGetAll<MasterItem>('units')).filter((x) => {
      const n = String(x.name || '').trim().toLowerCase();
      return x.syncStatus !== 'synced' && n && !delUnits.has(n) && !srvUnitNames.has(n);
    });
    await idbClear('units');
    for (const pu of pendingU) await idbPut('units', pu);
    for (const item of srvUnits) {
      const obj = item as Record<string, unknown>;
      const name = typeof item === 'string' ? item.trim() : String(obj.name || obj.unitName || '').trim();
      if (!name || delUnits.has(name.toLowerCase())) continue;
      await idbPut('units', {
        id: typeof item === 'object' && obj.id ? String(obj.id) : `unit_srv_${name}`,
        name,
        syncStatus: 'synced',
        updatedAt: Date.now(),
      });
    }
  }

  if (hasAnyKey(data, ['payments', 'paymentMethods', 'payment_methods'])) {
    const srvPayments = extractServerMasterList(data, ['payments', 'paymentMethods', 'payment_methods']);
    const delPayments = normDeletedSet(data.deletedPayments);
    const srvPayNames = new Set(
      srvPayments
        .map((item) =>
          (typeof item === 'string'
            ? item
            : String((item as Record<string, unknown>)?.method || (item as Record<string, unknown>)?.name || '')
          )
            .trim()
            .toLowerCase()
        )
        .filter(Boolean)
    );
    const pendingP = (await idbGetAll<MasterItem>('payments')).filter((x) => {
      const n = String(x.name || '').trim().toLowerCase();
      return x.syncStatus !== 'synced' && n && !delPayments.has(n) && !srvPayNames.has(n);
    });
    await idbClear('payments');
    const seenPay = new Set<string>();
    for (const pp of pendingP) {
      const norm = normalizePaymentLabel(pp.name);
      if (!norm || seenPay.has(norm.toLowerCase())) continue;
      seenPay.add(norm.toLowerCase());
      await idbPut('payments', { ...pp, name: norm });
    }
    for (let i = 0; i < srvPayments.length; i++) {
      const item = srvPayments[i];
      const obj = item as Record<string, unknown>;
      const rawName = typeof item === 'string' ? item.trim() : String(obj.method || obj.name || '').trim();
      const name = normalizePaymentLabel(rawName);
      if (!name) continue;
      const lower = name.toLowerCase();
      if ((!isProtectedPaymentMethod(name) && delPayments.has(lower)) || seenPay.has(lower)) continue;
      seenPay.add(lower);
      await idbPut('payments', {
        id: typeof item === 'object' && obj.id ? String(obj.id) : `pay_srv_${lower}`,
        name,
        syncStatus: 'synced',
        createdAt: typeof item === 'object' && Number(obj.date) ? Number(obj.date) : Date.now() + i,
      });
    }
    if (!seenPay.has('cash')) {
      await idbPut('payments', {
        id: 'pay_default_cash',
        name: 'Cash',
        syncStatus: 'synced',
        createdAt: 1,
      });
    }
    if (!seenPay.has('credit')) {
      await idbPut('payments', {
        id: 'pay_default_credit',
        name: 'Credit',
        syncStatus: 'synced',
        createdAt: 2,
      });
    }
  }

  if (hasAnyKey(data, ['customers', 'customerList', 'customer_list'])) {
    const srvCustomers = extractServerMasterList(data, ['customers', 'customerList', 'customer_list']);
    const delCusts = normDeletedSet(data.deletedCustomers);
    const pendingC = (await idbGetAll<MasterItem>('customers')).filter((x) => {
      const n = String(x.name || '').trim().toLowerCase();
      return x.syncStatus !== 'synced' && n && !delCusts.has(n);
    });
    await idbClear('customers');
    for (const pc of pendingC) await idbPut('customers', pc);
    for (const item of srvCustomers) {
      const obj = item as Record<string, unknown>;
      const name = typeof item === 'string' ? item.trim() : String(obj.name || obj.customerName || '').trim();
      if (!name || name === 'Not Register' || delCusts.has(name.toLowerCase())) continue;
      await idbPut('customers', {
        id: typeof item === 'object' && obj.id ? String(obj.id) : `cust_srv_${name}`,
        numericId: typeof item === 'object' ? Number(obj.id) || 0 : 0,
        name,
        phone: typeof item === 'object' ? String(obj.phone || obj.phoneNo || '').trim() : '',
        address: typeof item === 'object' ? String(obj.address || '').trim() : '',
        note: typeof item === 'object' ? String(obj.note || '').trim() : '',
        syncStatus: 'synced',
        updatedAt: Date.now(),
      });
    }
  }

  const cashierOnly = isCashierRole(session);

  if (!cashierOnly && hasAnyKey(data, ['suppliers', 'supplierList', 'supplier_list'])) {
    const srvSuppliers = extractServerMasterList(data, ['suppliers', 'supplierList', 'supplier_list']);
    const delSups = normDeletedSet(data.deletedSuppliers);
    const pendingS = (await idbGetAll<MasterItem>('suppliers')).filter((x) => {
      const n = String(x.name || '').trim().toLowerCase();
      return x.syncStatus !== 'synced' && n && !delSups.has(n);
    });
    await idbClear('suppliers');
    for (const ps of pendingS) await idbPut('suppliers', ps);
    for (const item of srvSuppliers) {
      const obj = item as Record<string, unknown>;
      const name = typeof item === 'string' ? item.trim() : String(obj.name || obj.supplierName || '').trim();
      if (!name || name === 'Not Register' || delSups.has(name.toLowerCase())) continue;
      await idbPut('suppliers', {
        id: typeof item === 'object' && obj.id ? String(obj.id) : `sup_srv_${name}`,
        numericId: typeof item === 'object' ? Number(obj.id) || 0 : 0,
        name,
        phone: typeof item === 'object' ? String(obj.phone || obj.phoneNo || '').trim() : '',
        address: typeof item === 'object' ? String(obj.address || '').trim() : '',
        note: typeof item === 'object' ? String(obj.note || '').trim() : '',
        syncStatus: 'synced',
        updatedAt: Date.now(),
      });
    }
  } else if (cashierOnly) {
    await idbClear('suppliers');
  }

  if (!cashierOnly && Array.isArray(data.expenseCategories)) {
    const srvExpCats = data.expenseCategories as unknown[];
    const delEC = normDeletedSet(data.deletedExpenseCategories);
    const pendingEC = (await idbGetAll<ExpenseCategory>('expense_categories')).filter((x) => {
      const n = String(x.name || '').trim().toLowerCase();
      return x.syncStatus !== 'synced' && n && !delEC.has(n);
    });
    await idbClear('expense_categories');
    for (const pec of pendingEC) await idbPut('expense_categories', pec);
    for (const item of srvExpCats) {
      const obj = item as Record<string, unknown>;
      const name = typeof item === 'string' ? item.trim() : String(obj.name || '').trim();
      if (!name || delEC.has(name.toLowerCase())) continue;
      await idbPut('expense_categories', {
        id: `ec_srv_${name}`,
        name,
        iconName: typeof item === 'object' ? String(obj.iconName || 'ShoppingCart') : 'ShoppingCart',
        syncStatus: 'synced',
        updatedAt: Date.now(),
      });
    }
  } else if (cashierOnly) {
    await idbClear('expense_categories');
  }

  const serverProducts = Array.isArray(data.products) ? (data.products as Record<string, unknown>[]) : [];
  await idbClear('products');
  for (let i = 0; i < serverProducts.length; i++) {
    const p = serverProducts[i];
    const id = Number(p.id || p.product_id) || Date.now() + i;
    const productKey = `${id}_${String(p.name || i).trim()}`;
    const gName = String(p.groupName || p.group_name || '').trim();
    const uName = String(p.unit || '').trim();
    const rawUnitPrices = Array.isArray(p.unitPrices)
      ? (p.unitPrices as UnitTier[])
      : Array.isArray(p.unit_prices)
        ? (p.unit_prices as UnitTier[])
        : [];
    const safeUnitPrices = cashierOnly
      ? rawUnitPrices.map((u) => ({ ...u, purchasePrice: 0 }))
      : rawUnitPrices;

    await idbPut('products', {
      productKey,
      id,
      product_id: id,
      name: String(p.name || ''),
      groupName: gName,
      barcode: String(p.barcode || ''),
      unit: uName || 'Pc',
      purchasePrice: cashierOnly ? 0 : Number(p.purchasePrice ?? p.purchase_price) || 0,
      sellingPrice: Number(p.sellingPrice ?? p.selling_price) || 0,
      quantity: Number(p.quantity) || 0,
      alertQuantity: Number(p.alertQuantity ?? p.alert_quantity) || 0,
      trackStock: p.trackStock !== false,
      expireDate: Number(p.expireDate ?? p.expire_date) || 0,
      expireAlertDays: p.expireAlertDays !== undefined ? Number(p.expireAlertDays) : 30,
      imageUri: String(p.imageUri || ''),
      unitPrices: safeUnitPrices,
      updatedAt: Date.now(),
    });
  }

  if (Array.isArray(data.vouchers)) {
    const existingLocalOrders = await idbGetAll<OrderRecord>('orders');
    const localItemsBackup = new Map<string, VoucherItemRecord[]>();
    for (const lo of existingLocalOrders) {
      const key = String(lo.voucher?.receiptNo || lo.clientOrderId || '').trim();
      if (key && Array.isArray(lo.items) && lo.items.length > 0) {
        localItemsBackup.set(key, lo.items);
      }
    }

    const pendingLocalOrders = existingLocalOrders.filter(
      (o) =>
        o.syncStatus !== 'synced' &&
        !isDeletedVoucherRecord(o.voucher as unknown as Record<string, unknown>) &&
        (!cashierOnly || !o.voucher?.isPurchase)
    );
    await idbClear('orders');
    for (const po of pendingLocalOrders) await idbPut('orders', po);

    const globalItemsPool = [
      ...(Array.isArray(data.voucherItems) ? (data.voucherItems as Record<string, unknown>[]) : []),
      ...(Array.isArray(data.voucher_items) ? (data.voucher_items as Record<string, unknown>[]) : []),
      ...(Array.isArray(data.items) ? (data.items as Record<string, unknown>[]) : []),
    ];

    for (let i = 0; i < data.vouchers.length; i++) {
      const vWrap = data.vouchers[i] as Record<string, unknown>;
      const v = (vWrap.voucher as Record<string, unknown>) || vWrap;
      if (isDeletedVoucherRecord(vWrap) || isDeletedVoucherRecord(v)) continue;

      const isPurchaseVoucher = Boolean(v.isPurchase === true || v.is_purchase === true || v.is_purchase === 1);
      if (cashierOnly && isPurchaseVoucher) continue;

      const rNo = String(v.receiptNo || v.receipt_no || `SRV-${Date.now()}-${i}`).trim();
      let vItems = normalizeVoucherItemsArray(vWrap, v, globalItemsPool);
      if (vItems.length === 0 && localItemsBackup.has(rNo)) {
        vItems = localItemsBackup.get(rNo) || [];
      }
      if (cashierOnly) {
        vItems = vItems.map((it) => ({ ...it, purchasePrice: 0 }));
      }
      const ts = Number(v.timestamp || v.createdAt || v.created_at) || Date.now();

      await idbPut('orders', {
        clientOrderId: rNo,
        syncStatus: 'synced',
        createdAt: ts,
        voucher: {
          id: v.id ? Number(v.id) : null,
          receiptNo: rNo,
          timestamp: ts,
          cashierName: String(v.cashierName || v.cashier_name || 'Cashier'),
          totalAmount: Number(v.totalAmount ?? v.total_amount) || 0,
          totalItems: Number(v.totalItems ?? v.total_items) || vItems.length,
          customerName: String(v.customerName || v.customer_name || '').trim() || 'Not Register',
          paymentMethod: String(v.paymentMethod || v.payment_method || '').trim() || 'CASH',
          isCompleted: v.isCompleted !== false,
          isPurchase: isPurchaseVoucher,
          isDeleted: false,
          paidAmount: Number(v.paidAmount ?? v.paid_amount ?? v.totalAmount) || 0,
          changeAmount: Number(v.changeAmount ?? v.change_amount) || 0,
          balanceAmount: Number(v.balanceAmount ?? v.balance_amount) || 0,
          discount: Number(v.discount) || 0,
          fee: Number(v.fee) || 0,
          note: String(v.note || ''),
        },
        items: vItems,
      });
    }
  }

  if (!cashierOnly && Array.isArray(data.expenses)) {
    const existingExp = await idbGetAll<ExpenseRecord>('expenses');
    const pendingExp = existingExp.filter((e) => e.syncStatus !== 'synced');
    await idbClear('expenses');
    for (const pe of pendingExp) await idbPut('expenses', pe);
    for (let i = 0; i < data.expenses.length; i++) {
      const e = data.expenses[i] as Record<string, unknown>;
      if (isDeletedVoucherRecord(e)) continue;
      const ts = Number(e.timestamp) || Date.now() - i;
      await idbPut('expenses', {
        expenseId: `CLOUD-EXP-${ts}-${i}`,
        title: String(e.description || e.categoryName || 'Expense'),
        category: String(e.categoryName || 'General'),
        amount: Number(e.amount) || 0,
        paymentMethod: String(e.paymentMethod || 'CASH'),
        note: String(e.note || ''),
        createdAt: ts,
        dateString: String(e.dateString || ''),
        timeString: String(e.timeString || ''),
        syncStatus: 'synced',
      });
    }
  } else if (cashierOnly) {
    await idbClear('expenses');
  }

  if (!cashierOnly && Array.isArray(data.stockAdjustments)) {
    const pendingSA = (await idbGetAll<StockAdjustment>('stock_adjustments')).filter((x) => x.syncStatus !== 'synced');
    await idbClear('stock_adjustments');
    for (const psa of pendingSA) await idbPut('stock_adjustments', psa);
    for (let i = 0; i < data.stockAdjustments.length; i++) {
      const sa = data.stockAdjustments[i] as Record<string, unknown>;
      const ts = Number(sa.timestamp) || Date.now() - i;
      await idbPut('stock_adjustments', {
        id: `SRV-ADJ-${ts}-${i}`,
        productId: Number(sa.productId) || 0,
        productName: String(sa.productName || ''),
        adjustmentType: sa.adjustmentType === 'STOCK_IN' ? 'STOCK_IN' : 'STOCK_OUT',
        reasonTitle: String(sa.reasonTitle || ''),
        description: String(sa.description || ''),
        quantity: Number(sa.quantity) || 0,
        beforeQuantity: Number(sa.beforeQuantity) || 0,
        afterQuantity: Number(sa.afterQuantity) || 0,
        timestamp: ts,
        adjustedBy: String(sa.adjustedBy || ''),
        syncStatus: 'synced',
      });
    }
  } else if (cashierOnly) {
    await idbClear('stock_adjustments');
  }

  return { ok: true, count: serverProducts.length };
}

let isSyncRunning = false;

export async function runFullSync(
  session: UserSession | null,
  options: { pull?: boolean } = {}
): Promise<{
  ok: boolean;
  offline?: boolean;
  busy?: boolean;
  message?: string;
  master?: number;
  orders?: number;
  expenses?: number;
  pulledProducts?: number;
}> {
  const activeSession = session || (await getSavedSession());
  if (!activeSession?.authToken) return { ok: false, message: 'No active session' };
  if (!navigator.onLine) return { ok: false, offline: true, message: 'Offline mode' };
  if (isSyncRunning) return { ok: false, busy: true, message: 'Sync already in progress' };

  isSyncRunning = true;
  try {
    const masterCount = await syncAllMasterStores(activeSession);
    const orderRes = await syncPendingOrders(activeSession);
    const ordersCount = orderRes.ok ? orderRes.syncedCount : 0;
    const expRes = await syncExpensesToServer(activeSession);
    const expensesCount = expRes.ok ? expRes.syncedCount : 0;

    let pulledProducts = 0;
    if (options.pull) {
      const pullRes = await pullProductsFromServer(activeSession);
      if (pullRes.ok) {
        pulledProducts = pullRes.count || 0;
      }
    }

    return {
      ok: true,
      master: masterCount,
      orders: ordersCount,
      expenses: expensesCount,
      pulledProducts,
    };
  } catch (err: unknown) {
    return { ok: false, message: err instanceof Error ? err.message : 'Sync error' };
  } finally {
    isSyncRunning = false;
  }
}

export async function batchImportProducts(
  session: UserSession,
  rows: Array<{
    name: string;
    groupName?: string;
    barcode?: string;
    unit?: string;
    purchasePrice?: number;
    sellingPrice?: number;
    quantity?: number;
    alertQuantity?: number;
    trackStock?: boolean;
  }>
): Promise<{
  ok: boolean;
  message?: string;
  inserted: number;
  updated: number;
  total: number;
  cloudSynced: boolean;
}> {
  if (isCashierRole(session)) {
    return { ok: false, message: 'Cashier အကောင့်ဖြင့် Excel Import လုပ်ခွင့် မရှိပါ', inserted: 0, updated: 0, total: 0, cloudSynced: false };
  }
  const cleanRows = rows
    .map((r) => ({
      name: String(r.name || '').trim(),
      groupName: String(r.groupName || '').trim(),
      barcode: String(r.barcode || '').trim(),
      unit: String(r.unit || 'Pc').trim() || 'Pc',
      purchasePrice: Math.max(0, Number(r.purchasePrice) || 0),
      sellingPrice: Math.max(0, Number(r.sellingPrice) || 0),
      quantity: Number(r.quantity) || 0,
      alertQuantity: Math.max(0, Number(r.alertQuantity) || 0),
      trackStock: r.trackStock !== false,
    }))
    .filter((r) => r.name.length > 0);

  if (cleanRows.length === 0) {
    return { ok: false, message: 'Import လုပ်ရန် ပစ္စည်း Data မတွေ့ပါ', inserted: 0, updated: 0, total: 0, cloudSynced: false };
  }

  const existingProducts = await getCachedProducts();
  const byBarcode = new Map<string, Product>();
  const byName = new Map<string, Product>();
  for (const p of existingProducts) {
    if (p.barcode && p.barcode.trim()) byBarcode.set(p.barcode.trim().toLowerCase(), p);
    if (p.name && p.name.trim()) byName.set(p.name.trim().toLowerCase(), p);
  }

  const existingGroups = await getAllGroups();
  const groupSet = new Set(existingGroups.map((g) => g.name.trim().toLowerCase()));
  const newGroups: MasterItem[] = [];

  const existingUnits = await getAllUnits();
  const unitSet = new Set(existingUnits.map((u) => u.name.trim().toLowerCase()));
  const newUnits: MasterItem[] = [];

  const now = Date.now();
  let inserted = 0;
  let updated = 0;
  const toSave: Product[] = [];

  cleanRows.forEach((row, idx) => {
    if (row.groupName && !groupSet.has(row.groupName.toLowerCase())) {
      groupSet.add(row.groupName.toLowerCase());
      newGroups.push({
        id: `grp_${now}_${idx}`,
        name: row.groupName,
        syncStatus: 'pending',
        updatedAt: now,
      });
    }
    if (row.unit && !unitSet.has(row.unit.toLowerCase())) {
      unitSet.add(row.unit.toLowerCase());
      newUnits.push({
        id: `unit_${now}_${idx}`,
        name: row.unit,
        syncStatus: 'pending',
        updatedAt: now,
      });
    }

    const matchByCode = row.barcode ? byBarcode.get(row.barcode.toLowerCase()) : undefined;
    const matchByName = byName.get(row.name.toLowerCase());
    const existing = matchByCode || matchByName;

    if (existing) {
      updated += 1;
    } else {
      inserted += 1;
    }

    const id = existing?.id || existing?.product_id || now + idx;
    const productObj: Product = {
      productKey: existing?.productKey || String(id),
      id,
      product_id: id,
      name: row.name,
      groupName: row.groupName || existing?.groupName || '',
      barcode: row.barcode || existing?.barcode || '',
      unit: row.unit || existing?.unit || 'Pc',
      purchasePrice: row.purchasePrice,
      sellingPrice: row.sellingPrice,
      quantity: row.quantity,
      alertQuantity: row.alertQuantity,
      trackStock: existing ? existing.trackStock : row.trackStock,
      expireDate: existing?.expireDate || 0,
      expireAlertDays: existing?.expireAlertDays ?? 30,
      imageUri: existing?.imageUri || '',
      unitPrices: existing?.unitPrices || [],
      updatedAt: now + idx,
    };

    if (productObj.barcode) byBarcode.set(productObj.barcode.toLowerCase(), productObj);
    byName.set(productObj.name.toLowerCase(), productObj);
    toSave.push(productObj);
  });

  if (newGroups.length > 0) await idbPutMany('groups', newGroups);
  if (newUnits.length > 0) await idbPutMany('units', newUnits);
  await idbPutMany('products', toSave);

  let cloudSynced = false;
  if (session?.authToken && navigator.onLine) {
    try {
      if (newGroups.length > 0) {
        const allG = await getAllGroups();
        const gOk = await pushMasterToCloud(session, 's03', { groups: allG.map((g) => g.name) });
        if (gOk) await idbPutMany('groups', allG.map((g) => ({ ...g, syncStatus: 'synced' as const })));
      }
      if (newUnits.length > 0) {
        const allU = await getAllUnits();
        const uOk = await pushMasterToCloud(session, 's05', { units: allU.map((u) => u.name) });
        if (uOk) await idbPutMany('units', allU.map((u) => ({ ...u, syncStatus: 'synced' as const })));
      }
      let allChunksOk = true;
      for (let i = 0; i < toSave.length; i += 100) {
        const chunk = toSave.slice(i, i + 100);
        const { statusCode, data } = await apiFetch(
          's16',
          {
            payload: {
              userPhone: session.phoneNo,
              products: chunk.map((p) => ({
                id: p.id,
                name: p.name,
                groupName: p.groupName,
                purchasePrice: p.purchasePrice,
                sellingPrice: p.sellingPrice,
                unit: p.unit,
                trackStock: p.trackStock,
                barcode: p.barcode,
                quantity: p.quantity,
                alertQuantity: p.alertQuantity,
                imageUri: p.imageUri.startsWith('data:') ? '' : p.imageUri,
                expireDate: p.expireDate,
                expireAlertDays: p.expireAlertDays,
                unitPrices: p.unitPrices,
                isManualStockAdjustment: true,
              })),
            },
          },
          session
        );
        if (statusCode !== 200 || !data.success) {
          allChunksOk = false;
        }
      }
      cloudSynced = allChunksOk;
    } catch {
      cloudSynced = false;
    }
  }

  return { ok: true, inserted, updated, total: toSave.length, cloudSynced };
}

export async function batchImportContacts(
  session: UserSession,
  kind: 'customers' | 'suppliers',
  rows: Array<{ name: string; phone?: string; address?: string; note?: string }>
): Promise<{
  ok: boolean;
  message?: string;
  inserted: number;
  updated: number;
  total: number;
  cloudSynced: boolean;
}> {
  if (isCashierRole(session)) {
    return { ok: false, message: 'Cashier အကောင့်ဖြင့် Excel Import လုပ်ခွင့် မရှိပါ', inserted: 0, updated: 0, total: 0, cloudSynced: false };
  }
  const cleanRows = rows
    .map((r) => ({
      name: String(r.name || '').trim(),
      phone: String(r.phone || '').trim(),
      address: String(r.address || '').trim(),
      note: String(r.note || '').trim(),
    }))
    .filter((r) => r.name.length > 0 && r.name.toLowerCase() !== 'not register');

  if (cleanRows.length === 0) {
    return { ok: false, message: 'Import လုပ်ရန် Data မတွေ့ပါ', inserted: 0, updated: 0, total: 0, cloudSynced: false };
  }

  const existing = await idbGetAll<MasterItem>(kind);
  const byName = new Map<string, MasterItem>();
  for (const item of existing) {
    if (item.name) byName.set(item.name.trim().toLowerCase(), item);
  }

  const now = Date.now();
  const prefix = kind === 'customers' ? 'cust' : 'sup';
  let inserted = 0;
  let updated = 0;
  const toSave: MasterItem[] = [];

  cleanRows.forEach((row, idx) => {
    const prev = byName.get(row.name.toLowerCase());
    if (prev) updated += 1;
    else inserted += 1;

    const numericId = prev?.numericId || Number(prev?.id) || now + idx;
    const record: MasterItem = {
      id: prev?.id || `${prefix}_${numericId}`,
      numericId,
      name: row.name,
      phone: row.phone || prev?.phone || '',
      address: row.address || prev?.address || '',
      note: row.note || prev?.note || '',
      syncStatus: 'pending',
      updatedAt: now + idx,
    };
    byName.set(record.name.toLowerCase(), record);
    toSave.push(record);
  });

  await idbPutMany(kind, toSave);

  let cloudSynced = false;
  if (session?.authToken && navigator.onLine) {
    const opCode: GatewayOp = kind === 'customers' ? 's09' : 's11';
    const payloadKey = kind;
    cloudSynced = await pushMasterToCloud(session, opCode, {
      [payloadKey]: toSave.map((c) => ({
        id: c.numericId || 0,
        name: c.name,
        phone: c.phone || '',
        address: c.address || '',
        note: c.note || '',
      })),
    });
    if (cloudSynced) {
      await idbPutMany(
        kind,
        toSave.map((c) => ({ ...c, syncStatus: 'synced' as const }))
      );
    }
  }

  return { ok: true, inserted, updated, total: toSave.length, cloudSynced };
}

export async function batchImportExpenses(
  session: UserSession,
  rows: Array<{
    title: string;
    category?: string;
    amount: number;
    paymentMethod?: string;
    dateInput?: string | number;
    note?: string;
  }>
): Promise<{
  ok: boolean;
  message?: string;
  total: number;
  cloudSynced: boolean;
}> {
  if (isCashierRole(session)) {
    return { ok: false, message: 'Cashier အကောင့်ဖြင့် Excel Import လုပ်ခွင့် မရှိပါ', total: 0, cloudSynced: false };
  }

  const baseNow = Date.now();
  const existingCats = await getAllExpenseCategories();
  const catSet = new Set(existingCats.map((c) => c.name.trim().toLowerCase()));
  const newCats: ExpenseCategory[] = [];
  const toSave: ExpenseRecord[] = [];

  rows.forEach((row, idx) => {
    const cleanTitle = String(row.title || '').trim();
    const numAmount = Number(row.amount) || 0;
    if (!cleanTitle || numAmount <= 0) return;

    const cleanCat = String(row.category || 'အထွေထွေ').trim() || 'အထွေထွေ';
    if (!catSet.has(cleanCat.toLowerCase())) {
      catSet.add(cleanCat.toLowerCase());
      newCats.push({
        id: `ec_${baseNow}_${idx}`,
        name: cleanCat,
        iconName: 'ShoppingCart',
        syncStatus: 'pending',
        updatedAt: baseNow + idx,
      });
    }

    let ts = baseNow + idx;
    if (typeof row.dateInput === 'number' && Number.isFinite(row.dateInput) && row.dateInput > 20000) {
      // Excel serial date (days since 1899-12-30)
      ts = Math.round((row.dateInput - 25569) * 86400 * 1000) + idx;
    } else if (typeof row.dateInput === 'string' && row.dateInput.trim()) {
      const raw = row.dateInput.trim();
      const dmy = raw.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
      if (dmy) {
        const dt = new Date(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]), 12, 0, 0);
        if (!Number.isNaN(dt.getTime())) ts = dt.getTime() + idx;
      } else {
        const parsed = Date.parse(raw);
        if (!Number.isNaN(parsed)) ts = parsed + idx;
      }
    }

    const d = new Date(ts);
    const dateString = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
    const timeString = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

    toSave.push({
      expenseId: `EXP-${ts}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      title: cleanTitle,
      category: cleanCat,
      amount: numAmount,
      paymentMethod: String(row.paymentMethod || 'CASH').trim() || 'CASH',
      note: String(row.note || '').trim(),
      cashierName: session?.username || 'Admin',
      createdAt: ts,
      dateString,
      timeString,
      syncStatus: 'pending',
    });
  });

  if (toSave.length === 0) {
    return { ok: false, message: 'Import လုပ်ရန် အသုံးစရိတ် Data (Title နှင့် Amount > 0) မတွေ့ပါ', total: 0, cloudSynced: false };
  }

  if (newCats.length > 0) await idbPutMany('expense_categories', newCats);
  await idbPutMany('expenses', toSave);

  let cloudSynced = false;
  if (session?.authToken && navigator.onLine) {
    if (newCats.length > 0) {
      const catOk = await pushMasterToCloud(session, 's13', {
        expenseCategories: newCats.map((ec) => ({ name: ec.name, iconName: ec.iconName })),
      });
      if (catOk) {
        await idbPutMany(
          'expense_categories',
          newCats.map((ec) => ({ ...ec, syncStatus: 'synced' as const }))
        );
      }
    }
    const expRes = await syncExpensesToServer(session).catch(() => ({ ok: false }));
    cloudSynced = Boolean(expRes?.ok);
  }

  return { ok: true, total: toSave.length, cloudSynced };
}

