import React, { useMemo, useState } from 'react';
import {
  fmtMoney,
  formatExpiryInput,
  getCurrencySymbol,
  getExpiryStatus,
  isExpiringOrExpiredProduct,
  isLowStockProduct,
} from '../lib/format';
import {
  compressImageFileToDataUrl,
  deleteProductItem,
  resolveProductImageUrl,
  saveProductItem,
  saveUnitItem,
} from '../lib/sync';
import type { ConfirmModalState, MasterItem, Product, UnitTier, UserSession } from '../types';

interface ProductsPageProps {
  session: UserSession;
  products: Product[];
  groups: MasterItem[];
  units: MasterItem[];
  onRefresh: () => Promise<void>;
  onNotice: (msg: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
  onConfirm: (cfg: Omit<ConfirmModalState, 'open'>) => void;
}

export const ProductsPage: React.FC<ProductsPageProps> = ({
  session,
  products,
  groups,
  units,
  onRefresh,
  onNotice,
  onConfirm,
}) => {
  const [search, setSearch] = useState('');
  const [selectedGroup, setSelectedGroup] = useState('ALL');
  const [alertFilter, setAlertFilter] = useState<'ALL' | 'LOW_STOCK' | 'EXPIRING'>('ALL');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>(() =>
    localStorage.getItem('unpos_product_view_mode') === 'list' ? 'list' : 'grid'
  );

  // Add / Edit Product Modal state
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [saving, setSaving] = useState(false);

  const [name, setName] = useState('');
  const [groupName, setGroupName] = useState('');
  const [barcode, setBarcode] = useState('');
  const [unit, setUnit] = useState('');
  const [purchasePrice, setPurchasePrice] = useState('');
  const [sellingPrice, setSellingPrice] = useState('');
  const [quantity, setQuantity] = useState('');
  const [alertQuantity, setAlertQuantity] = useState('');
  const [trackStock, setTrackStock] = useState(true);
  const [expireDateStr, setExpireDateStr] = useState('');
  const [expireAlertDays, setExpireAlertDays] = useState('');
  const [imageUri, setImageUri] = useState('');
  const [unitPrices, setUnitPrices] = useState<UnitTier[]>([]);

  const [quickUnitOpen, setQuickUnitOpen] = useState(false);
  const [quickUnitName, setQuickUnitName] = useState('');

  const currency = getCurrencySymbol();

  const groupNames = useMemo(() => {
    const saved = groups.map((g) => String(g.name || '').trim()).filter(Boolean);
    const fromProds = products.map((p) => String(p.groupName || '').trim()).filter(Boolean);
    return ['ALL', ...Array.from(new Set([...saved, ...fromProds]))];
  }, [groups, products]);

  const unitNamesList = useMemo(() => {
    const set = new Set(units.map((u) => String(u.name || '').trim()).filter(Boolean));
    if (unit && !Array.from(set).some((x) => x.toLowerCase() === unit.toLowerCase())) {
      set.add(unit);
    }
    if (set.size === 0) {
      set.add('Pc');
    }
    return Array.from(set);
  }, [units, unit]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const pGroup = String(p.groupName || '').trim();
      if (selectedGroup !== 'ALL' && pGroup !== selectedGroup) return false;
      if (alertFilter === 'LOW_STOCK' && !isLowStockProduct(p)) return false;
      if (alertFilter === 'EXPIRING' && !isExpiringOrExpiredProduct(p)) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q) ||
        pGroup.toLowerCase().includes(q)
      );
    });
  }, [products, search, selectedGroup, alertFilter]);

  const toggleViewMode = (mode: 'grid' | 'list') => {
    setViewMode(mode);
    localStorage.setItem('unpos_product_view_mode', mode);
  };

  const zeroHint = (val: unknown) => {
    const n = Number(val);
    return !Number.isFinite(n) || n === 0 ? '' : String(val);
  };

  const openModal = (p: Product | null) => {
    setEditingProduct(p);
    if (p) {
      setName(p.name || '');
      setGroupName(p.groupName || '');
      setBarcode(p.barcode || '');
      setUnit(p.unit || units[0]?.name || '');
      setPurchasePrice(zeroHint(p.purchasePrice));
      setSellingPrice(zeroHint(p.sellingPrice));
      setQuantity(zeroHint(p.quantity));
      setAlertQuantity(zeroHint(p.alertQuantity));
      setTrackStock(p.trackStock !== false);
      setExpireDateStr(formatExpiryInput(p.expireDate));
      setExpireAlertDays(p.expireAlertDays && Number(p.expireAlertDays) > 0 ? String(p.expireAlertDays) : '');
      setImageUri(p.imageUri || '');
      setUnitPrices(Array.isArray(p.unitPrices) ? p.unitPrices.map((u) => ({ ...u })) : []);
    } else {
      setName('');
      setGroupName('');
      setBarcode('');
      setUnit('');
      setPurchasePrice('');
      setSellingPrice('');
      setQuantity('');
      setAlertQuantity('');
      setTrackStock(true);
      setExpireDateStr('');
      setExpireAlertDays('');
      setImageUri('');
      setUnitPrices([]);
    }
    setQuickUnitOpen(false);
    setDialogOpen(true);
  };

  const handleImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageFileToDataUrl(file);
      setImageUri(dataUrl);
    } catch (err: unknown) {
      onNotice(err instanceof Error ? err.message : 'ပုံဖတ်၍မရပါ', 'error');
    }
    e.target.value = '';
  };

  const handleQuickAddUnit = async () => {
    if (!quickUnitName.trim()) return;
    const res = await saveUnitItem({ name: quickUnitName.trim() }, session);
    if (res.ok) {
      setUnit(quickUnitName.trim());
      setQuickUnitName('');
      setQuickUnitOpen(false);
      await onRefresh();
      onNotice('ယူနစ်အသစ် ထည့်သွင်းပြီးပါပြီ', 'success');
    } else {
      onNotice(res.message || 'ယူနစ်ထည့်မရပါ', 'error');
    }
  };

  const addUnitTierRow = () => {
    setUnitPrices((prev) => [
      ...prev,
      {
        unitName: '',
        conversionFactor: 0,
        purchasePrice: 0,
        sellingPrice: 0,
      },
    ]);
  };

  const updateTier = (idx: number, patch: Partial<UnitTier>) => {
    setUnitPrices((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        const next = { ...row, ...patch };
        if (patch.conversionFactor !== undefined) {
          const factor = Math.max(0, Number(patch.conversionFactor) || 0);
          next.purchasePrice = factor > 0 ? (Number(purchasePrice) || 0) * factor : 0;
          next.sellingPrice = factor > 0 ? (Number(sellingPrice) || 0) * factor : 0;
        }
        return next;
      })
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const expMs = expireDateStr ? new Date(expireDateStr).getTime() || 0 : 0;
    const res = await saveProductItem({
      session,
      existingProduct: editingProduct,
      formValues: {
        name,
        groupName,
        barcode,
        unit,
        purchasePrice: Number(purchasePrice) || 0,
        sellingPrice: Number(sellingPrice) || 0,
        quantity: editingProduct ? Number(editingProduct.quantity) || 0 : Number(quantity) || 0,
        alertQuantity: Number(alertQuantity) || 0,
        trackStock,
        expireDate: expMs,
        expireAlertDays: Number(expireAlertDays) || 30,
        imageUri,
        unitPrices,
      },
    });
    setSaving(false);

    if (res.ok) {
      setDialogOpen(false);
      await onRefresh();
      onNotice(
        res.cloudSynced
          ? 'ကုန်ပစ္စည်းကို သိမ်းဆည်းပြီး Cloud သို့ Sync လုပ်ပြီးပါပြီ'
          : 'ကုန်ပစ္စည်းကို ဖုန်းထဲတွင် သိမ်းဆည်းပြီးပါပြီ',
        'success'
      );
    } else {
      onNotice(res.message || 'သိမ်းဆည်း၍မရပါ', 'error');
    }
  };

  const handleDeleteFromDialog = () => {
    if (!editingProduct) return;
    const target = editingProduct;
    onConfirm({
      title: 'ကုန်ပစ္စည်း ဖျက်မည်လား?',
      message: `"${target.name}" ကို ဖျက်လိုက်ပါက စာရင်းမှ အပြီးအပိုင် ပျက်သွားပါမည်။`,
      confirmLabel: 'ဖျက်မည်',
      cancelLabel: 'မလုပ်တော့ပါ',
      destructive: true,
      onConfirm: async () => {
        setDialogOpen(false);
        await deleteProductItem({ session, product: target });
        await onRefresh();
        onNotice(`"${target.name}" ကို ဖျက်ပြီးပါပြီ`, 'success');
      },
    });
  };

  const previewImg = resolveProductImageUrl(imageUri);

  return (
    <>
      <section className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 flex-wrap">
            <h2 className="font-bold text-base sm:text-lg text-slate-900">ကုန်ပစ္စည်းများ</h2>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-indigo-50 text-indigo-700 tabular-nums">
              {filtered.length} / {products.length} မျိုး
            </span>
          </div>

          <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ပစ္စည်း / Barcode ရှာရန်..."
              className="flex-1 sm:w-60 px-3 py-2 sm:py-1.5 rounded-xl border border-slate-300 bg-slate-50 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />

            <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200 shrink-0">
              <button
                type="button"
                onClick={() => toggleViewMode('grid')}
                className={`px-2.5 py-1.5 sm:py-1 rounded-lg text-xs font-bold ${
                  viewMode === 'grid' ? 'bg-white text-indigo-700 shadow-2xs' : 'text-slate-600'
                }`}
              >
                ⊞ Grid
              </button>
              <button
                type="button"
                onClick={() => toggleViewMode('list')}
                className={`px-2.5 py-1.5 sm:py-1 rounded-lg text-xs font-bold ${
                  viewMode === 'list' ? 'bg-white text-indigo-700 shadow-2xs' : 'text-slate-600'
                }`}
              >
                ☰ List
              </button>
            </div>

            <button
              type="button"
              onClick={() => openModal(null)}
              className="px-3.5 py-2 sm:py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-semibold shrink-0"
            >
              + ပစ္စည်းအသစ်ထည့်ရန်
            </button>
          </div>
        </div>

        <div className="px-4 sm:px-6 py-2.5 bg-slate-50/80 border-b border-slate-200 flex items-center gap-2 overflow-x-auto scrollbar-thin">
          <span className="text-xs font-bold text-slate-500 shrink-0">အမျိုးအစား:</span>
          {groupNames.map((grp) => {
            const selected = selectedGroup === grp;
            const label = grp === 'ALL' ? 'အားလုံး' : grp;
            return (
              <button
                key={grp}
                type="button"
                onClick={() => setSelectedGroup(grp)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 transition ${
                  selected
                    ? 'bg-indigo-600 text-white'
                    : 'bg-white hover:bg-slate-200 text-slate-700 border border-slate-200'
                }`}
              >
                {label}
              </button>
            );
          })}
          <span className="text-slate-300">|</span>
          <button
            type="button"
            onClick={() => setAlertFilter((prev) => (prev === 'LOW_STOCK' ? 'ALL' : 'LOW_STOCK'))}
            className={`px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 ${
              alertFilter === 'LOW_STOCK'
                ? 'bg-rose-600 text-white'
                : 'bg-white border border-rose-200 text-rose-700'
            }`}
          >
            Low Stock
          </button>
          <button
            type="button"
            onClick={() => setAlertFilter((prev) => (prev === 'EXPIRING' ? 'ALL' : 'EXPIRING'))}
            className={`px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 ${
              alertFilter === 'EXPIRING'
                ? 'bg-amber-600 text-white'
                : 'bg-white border border-amber-200 text-amber-800'
            }`}
          >
            Expire နီး/ကုန်
          </button>
        </div>

        <div className="p-4 sm:p-5">
          {filtered.length === 0 ? (
            <div className="text-center py-14 text-sm text-slate-400">
              ကုန်ပစ္စည်း မရှိပါ။ "+ ပစ္စည်းအသစ်ထည့်ရန်" ကို နှိပ်ပြီး ထည့်နိုင်ပါသည်။
            </div>
          ) : viewMode === 'list' ? (
            <div className="rounded-2xl border border-slate-200 divide-y divide-slate-100">
              {filtered.map((p) => {
                const expInfo = getExpiryStatus(p);
                const lowStock = isLowStockProduct(p);
                const imgSrc = resolveProductImageUrl(p.imageUri);
                return (
                  <button
                    key={p.productKey}
                    type="button"
                    onClick={() => openModal(p)}
                    className="w-full text-left p-3 flex items-center justify-between gap-3 hover:bg-indigo-50/40 transition"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-11 h-11 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center overflow-hidden shrink-0">
                        {imgSrc ? (
                          <img src={imgSrc} alt={p.name} className="w-full h-full object-cover" />
                        ) : (
                          <span className="text-lg">📦</span>
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-sm text-slate-900">{p.name}</span>
                          {p.groupName && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700">
                              {p.groupName}
                            </span>
                          )}
                          {lowStock && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700">
                              Low Stock
                            </span>
                          )}
                          {(expInfo.status === 'expired' || expInfo.status === 'soon') && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800">
                              {expInfo.label}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap gap-x-2 tabular-nums">
                          <span>
                            Stock: <b className="text-slate-800">{p.quantity}</b> {p.unit}
                          </span>
                          <span>
                            • ရောင်းဈေး: <b className="text-indigo-700">{fmtMoney(p.sellingPrice)}</b>
                          </span>
                          {p.barcode && <span className="font-mono">• {p.barcode}</span>}
                        </div>
                      </div>
                    </div>
                    <span className="text-xs text-slate-400 font-semibold shrink-0">›</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2.5 sm:gap-3">
              {filtered.map((p) => {
                const imgSrc = resolveProductImageUrl(p.imageUri);
                const lowStock = isLowStockProduct(p);
                return (
                  <button
                    key={p.productKey}
                    type="button"
                    onClick={() => openModal(p)}
                    className={`group bg-white rounded-xl p-2.5 border ${
                      lowStock ? 'border-rose-300' : 'border-slate-200'
                    } hover:border-indigo-400 hover:shadow-sm active:scale-[0.98] transition flex flex-col items-center text-center`}
                  >
                    <div className="w-full aspect-square rounded-lg bg-slate-100 border border-slate-100 flex items-center justify-center overflow-hidden mb-1.5 relative">
                      {imgSrc ? (
                        <img
                          src={imgSrc}
                          alt={p.name}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                        />
                      ) : (
                        <span className="text-2xl text-slate-400">📦</span>
                      )}
                      <span
                        className={`absolute top-1 right-1 px-1.5 py-0.5 rounded bg-white/90 text-[10px] font-bold tabular-nums ${
                          Number(p.quantity) <= 0 ? 'text-rose-600' : 'text-slate-700'
                        }`}
                      >
                        {p.quantity}
                      </span>
                    </div>
                    <div className="font-semibold text-xs text-slate-800 group-hover:text-indigo-700 line-clamp-2 leading-snug w-full">
                      {p.name}
                    </div>
                    <div className="text-[11px] font-bold text-indigo-700 mt-0.5 tabular-nums">
                      {fmtMoney(p.sellingPrice)}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Product Add/Edit Modal */}
      {dialogOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-5">
          <div className="bg-white w-full max-w-xl max-h-[92vh] rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
              <h3 className="font-bold text-base text-slate-900">
                {editingProduct ? 'ကုန်ပစ္စည်း ပြင်ဆင်ရန်' : '+ ကုန်ပစ္စည်းအသစ် ထည့်ရန်'}
              </h3>
              <div className="flex items-center gap-1.5">
                {editingProduct && (
                  <button
                    type="button"
                    onClick={handleDeleteFromDialog}
                    title="ပစ္စည်းဖျက်မည်"
                    className="w-8 h-8 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 flex items-center justify-center transition"
                  >
                    🗑️
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setDialogOpen(false)}
                  className="w-8 h-8 rounded-lg hover:bg-slate-200/70 text-slate-600 font-bold flex items-center justify-center"
                >
                  ✕
                </button>
              </div>
            </div>

            <form onSubmit={handleSave} className="p-5 overflow-y-auto space-y-3.5 scrollbar-thin">
              <div className="flex items-center gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div className="w-16 h-16 rounded-xl bg-white border border-slate-200 flex items-center justify-center overflow-hidden shrink-0">
                  {previewImg ? (
                    <img src={previewImg} alt="preview" className="w-full h-full object-cover" />
                  ) : (
                    <span className="text-2xl text-slate-400">📦</span>
                  )}
                </div>
                <div className="flex-1 min-w-0 space-y-1.5">
                  <div className="text-xs font-semibold text-slate-700">ပစ္စည်းဓာတ်ပုံ</div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <label className="px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold cursor-pointer">
                      ပုံရွေးမည်
                      <input type="file" accept="image/*" onChange={handleImagePick} className="hidden" />
                    </label>
                    {imageUri && (
                      <button
                        type="button"
                        onClick={() => setImageUri('')}
                        className="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold"
                      >
                        ပုံဖျက်မည်
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">ပစ္စည်းအမည် *</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="ပစ္စည်းအမည်"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">အမျိုးအစား (Group)</label>
                  <input
                    type="text"
                    list="dlGroupList"
                    value={groupName}
                    onChange={(e) => setGroupName(e.target.value)}
                    placeholder="အမျိုးအစား"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                  <datalist id="dlGroupList">
                    {groups.map((g) => (
                      <option key={g.id} value={g.name} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Barcode</label>
                  <input
                    type="text"
                    value={barcode}
                    onChange={(e) => setBarcode(e.target.value)}
                    placeholder="Barcode"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-semibold text-slate-600">အခြေခံ ယူနစ် (Base Unit)</label>
                    <button
                      type="button"
                      onClick={() => setQuickUnitOpen((v) => !v)}
                      className="text-[11px] font-bold text-[#3B1F9F] hover:underline"
                    >
                      + ယူနစ်သစ်
                    </button>
                  </div>
                  <select
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                  >
                    <option value="">-- ယူနစ် ရွေးပါ --</option>
                    {unitNamesList.map((uName) => (
                      <option key={uName} value={uName}>
                        {uName}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">ဝယ်ဈေး ({currency})</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={purchasePrice}
                    onChange={(e) => setPurchasePrice(e.target.value)}
                    placeholder="0"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">ရောင်းဈေး ({currency})</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={sellingPrice}
                    onChange={(e) => setSellingPrice(e.target.value)}
                    placeholder="0"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm tabular-nums"
                  />
                </div>
              </div>

              {quickUnitOpen && (
                <div className="p-3 rounded-xl bg-[#F0ECFC] border border-[#D3C2FE] flex items-center gap-2">
                  <input
                    type="text"
                    value={quickUnitName}
                    onChange={(e) => setQuickUnitName(e.target.value)}
                    placeholder="ယူနစ်အမည်"
                    className="flex-1 px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm"
                  />
                  <button
                    type="button"
                    onClick={handleQuickAddUnit}
                    className="px-3 py-2 rounded-lg bg-[#3B1F9F] text-white text-xs font-bold shrink-0"
                  >
                    ထည့်မည်
                  </button>
                  <button
                    type="button"
                    onClick={() => setQuickUnitOpen(false)}
                    className="px-2.5 py-2 rounded-lg bg-white border border-slate-200 text-slate-600 text-xs font-bold"
                  >
                    ✕
                  </button>
                </div>
              )}

              <div className={`grid ${editingProduct ? 'grid-cols-2' : 'grid-cols-3'} gap-2.5 items-center`}>
                {!editingProduct && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">လက်ကျန် (Stock)</label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={quantity}
                      onChange={(e) => setQuantity(e.target.value)}
                      placeholder="0"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm tabular-nums"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Stock Noti (အနည်းဆုံး)</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={alertQuantity}
                    onChange={(e) => setAlertQuantity(e.target.value)}
                    placeholder="0"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm tabular-nums"
                  />
                </div>
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 pt-4">
                  <input
                    type="checkbox"
                    checked={trackStock}
                    onChange={(e) => setTrackStock(e.target.checked)}
                    className="rounded"
                  />
                  <span>Stock တွက်မည်</span>
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Expire Date (သက်တမ်းကုန်ရက်)</label>
                  <input
                    type="date"
                    value={expireDateStr}
                    onChange={(e) => setExpireDateStr(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Expire Noti (ကြိုသတိပေးရက်)</label>
                  <input
                    type="number"
                    min="0"
                    value={expireAlertDays}
                    onChange={(e) => setExpireAlertDays(e.target.value)}
                    placeholder="0"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm tabular-nums"
                  />
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700">Multi-Unit ယူနစ်ခွဲများ</span>
                  <button
                    type="button"
                    onClick={addUnitTierRow}
                    className="px-2.5 py-1 rounded-lg bg-[#F0ECFC] hover:bg-[#D3C2FE]/50 text-[#3B1F9F] text-xs font-bold"
                  >
                    + ယူနစ်အသစ်ထည့်မည်
                  </button>
                </div>

                <div className="space-y-2">
                  {unitPrices.length > 0 && (
                    <div className="grid grid-cols-12 gap-1.5 px-2 text-[11px] font-semibold text-slate-500">
                      <span className="col-span-3">ယူနစ်အမည်</span>
                      <span className="col-span-2">ပါဝင်မှု</span>
                      <span className="col-span-3">ဝယ်ဈေး</span>
                      <span className="col-span-3">ရောင်းဈေး</span>
                      <span className="col-span-1" />
                    </div>
                  )}
                  {unitPrices.map((u, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-12 gap-1.5 items-center bg-slate-50 p-2 rounded-xl border border-slate-200"
                    >
                      <input
                        type="text"
                        value={u.unitName}
                        onChange={(e) => updateTier(idx, { unitName: e.target.value })}
                        placeholder="ယူနစ်အမည်"
                        className="col-span-3 px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                      />
                      <input
                        type="number"
                        min="2"
                        value={zeroHint(u.conversionFactor)}
                        onChange={(e) =>
                          updateTier(idx, { conversionFactor: Math.max(0, Number(e.target.value) || 0) })
                        }
                        placeholder="0"
                        className="col-span-2 px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-xs tabular-nums"
                      />
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={zeroHint(u.purchasePrice)}
                        onChange={(e) =>
                          updateTier(idx, { purchasePrice: Math.max(0, Number(e.target.value) || 0) })
                        }
                        placeholder="0"
                        className="col-span-3 px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-xs tabular-nums"
                      />
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={zeroHint(u.sellingPrice)}
                        onChange={(e) =>
                          updateTier(idx, { sellingPrice: Math.max(0, Number(e.target.value) || 0) })
                        }
                        placeholder="0"
                        className="col-span-3 px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-xs tabular-nums"
                      />
                      <button
                        type="button"
                        onClick={() => setUnitPrices((prev) => prev.filter((_, i) => i !== idx))}
                        className="col-span-1 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold"
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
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
                  {saving ? 'သိမ်းနေသည်...' : editingProduct ? 'ပြင်ဆင်ချက် သိမ်းမည်' : 'သိမ်းမည်'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
};
