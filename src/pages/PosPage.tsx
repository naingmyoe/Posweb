import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PackageX } from 'lucide-react';
import {
  buildUniquePaymentOptions,
  extractOrderItemsSafe,
  fmtMoney,
  formatDateTimeDisplay,
  getCurrencySymbol,
  getProductUnitOptions,
  normalizePaymentLabel,
} from '../lib/format';
import {
  getReceiptSettings,
  printReceiptSmart,
  renderReceiptToThermalCanvas,
} from '../lib/printer';
import {
  createOfflinePosOrder,
  resolveProductImageUrl,
  saveProductItem,
  syncPendingOrders,
  updatePosOrderRecord,
} from '../lib/sync';
import type {
  CartItem,
  MasterItem,
  OrderRecord,
  Product,
  UnitOption,
  UnitTier,
  UserSession,
} from '../types';

interface PosPageProps {
  mode: 'sale' | 'purchase';
  session: UserSession;
  products: Product[];
  groups: MasterItem[];
  payments: MasterItem[];
  customers: MasterItem[];
  suppliers: MasterItem[];
  editingOrder: OrderRecord | null;
  onClearEditingOrder: () => void;
  onCartCountChange?: (count: number) => void;
  onOrderSaved: (order: OrderRecord) => Promise<void>;
  onProductUpdated?: () => Promise<void>;
  onNotice: (msg: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
}

export const PosPage: React.FC<PosPageProps> = ({
  mode,
  session,
  products,
  groups,
  payments,
  customers,
  suppliers,
  editingOrder,
  onClearEditingOrder,
  onCartCountChange,
  onOrderSaved,
  onProductUpdated,
  onNotice,
}) => {
  const isPurchase = mode === 'purchase';
  const isCashier = String(session.role || '').toUpperCase() === 'CASHIER';
  const currency = getCurrencySymbol();

  const [search, setSearch] = useState('');
  const [selectedGroup, setSelectedGroup] = useState('ALL');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>(() =>
    localStorage.getItem('unpos_pos_view_mode') === 'list' ? 'list' : 'grid'
  );
  const [mobileStep, setMobileStep] = useState<'products' | 'voucher'>('products');

  const [cart, setCart] = useState<CartItem[]>(() => {
    if (editingOrder && Boolean(editingOrder.voucher?.isPurchase) === isPurchase) {
      return (editingOrder.items || []).map((it) => ({
        productId: it.productId,
        productName: it.productName,
        unitName: it.unitName,
        conversionFactor: it.conversionFactor || 1,
        quantity: it.quantity,
        purchasePrice: it.purchasePrice,
        sellingPrice: it.sellingPrice,
        lineTotal: it.lineTotal,
      }));
    }
    return [];
  });

  const [partyName, setPartyName] = useState<string>(
    editingOrder && Boolean(editingOrder.voucher?.isPurchase) === isPurchase
      ? editingOrder.voucher?.customerName || 'Not Register'
      : 'Not Register'
  );
  const [paymentMethod, setPaymentMethod] = useState<string>(
    editingOrder && Boolean(editingOrder.voucher?.isPurchase) === isPurchase
      ? normalizePaymentLabel(editingOrder.voucher?.paymentMethod || payments[0]?.name || 'Cash') || 'Cash'
      : normalizePaymentLabel(payments[0]?.name || 'Cash') || 'Cash'
  );
  const [discount, setDiscount] = useState<string>(
    editingOrder && Boolean(editingOrder.voucher?.isPurchase) === isPurchase && editingOrder.voucher?.discount
      ? String(editingOrder.voucher.discount)
      : ''
  );
  const [fee, setFee] = useState<string>(
    editingOrder && Boolean(editingOrder.voucher?.isPurchase) === isPurchase && editingOrder.voucher?.fee
      ? String(editingOrder.voucher.fee)
      : ''
  );
  const [paidInput, setPaidInput] = useState<string>(
    editingOrder &&
      Boolean(editingOrder.voucher?.isPurchase) === isPurchase &&
      editingOrder.voucher?.paidAmount !== undefined
      ? String(editingOrder.voucher.paidAmount)
      : ''
  );
  const checkoutPaidInputRef = useRef<HTMLInputElement | null>(null);
  const [note, setNote] = useState<string>(
    editingOrder && Boolean(editingOrder.voucher?.isPurchase) === isPurchase
      ? editingOrder.voucher?.note || ''
      : ''
  );
  const [extraOpen, setExtraOpen] = useState(false);
  const [barcodeInput, setBarcodeInput] = useState('');
  const [saving, setSaving] = useState(false);

  const [checkoutModalOpen, setCheckoutModalOpen] = useState(false);
  const [checkoutStep, setCheckoutStep] = useState<'payment' | 'success'>('payment');
  const [completedOrder, setCompletedOrder] = useState<OrderRecord | null>(null);
  const [sendingReceipt, setSendingReceipt] = useState(false);

  const [unitPickerProduct, setUnitPickerProduct] = useState<Product | null>(null);
  const [editingCartIdx, setEditingCartIdx] = useState<number | null>(null);
  const [editItemQty, setEditItemQty] = useState('1');
  const [editItemPrice, setEditItemPrice] = useState('0');
  const [editItemSellingPrice, setEditItemSellingPrice] = useState('0');
  const [editItemUnitName, setEditItemUnitName] = useState('');

  const [priceEditProduct, setPriceEditProduct] = useState<Product | null>(null);
  const [priceBaseBuy, setPriceBaseBuy] = useState('');
  const [priceBaseSell, setPriceBaseSell] = useState('');
  const [priceUnitTiers, setPriceUnitTiers] = useState<
    Array<{ unitName: string; conversionFactor: number; purchasePrice: string; sellingPrice: string }>
  >([]);
  const [savingProductPrices, setSavingProductPrices] = useState(false);
  const [stockAlertModal, setStockAlertModal] = useState<{
    open: boolean;
    productName: string;
    unitName: string;
    availableQty: number;
  } | null>(null);

  useEffect(() => {
    onCartCountChange?.(cart.length);
  }, [cart.length, onCartCountChange]);

  const isEditingCurrentMode = Boolean(
    editingOrder && Boolean(editingOrder.voucher?.isPurchase) === isPurchase
  );
  const editingReceiptNo = isEditingCurrentMode
    ? editingOrder?.voucher?.receiptNo || editingOrder?.clientOrderId || ''
    : '';

  const partyOptions = isPurchase ? suppliers : customers;
  const paymentOptions = useMemo(() => {
    return buildUniquePaymentOptions(payments.map((p) => p.name), true);
  }, [payments]);

  const groupNames = useMemo(() => {
    const saved = groups.map((g) => String(g.name || '').trim()).filter(Boolean);
    const fromProds = products.map((p) => String(p.groupName || '').trim()).filter(Boolean);
    return ['ALL', ...Array.from(new Set([...saved, ...fromProds]))];
  }, [groups, products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const pGroup = String(p.groupName || '').trim();
      if (selectedGroup !== 'ALL' && pGroup !== selectedGroup) return false;
      if (!q) return true;
      return p.name.toLowerCase().includes(q) || p.barcode.toLowerCase().includes(q);
    });
  }, [products, search, selectedGroup]);

  const subTotal = useMemo(
    () => cart.reduce((sum, it) => sum + (Number(it.lineTotal) || 0), 0),
    [cart]
  );
  const discNum = Math.max(0, Number(discount) || 0);
  const feeNum = Math.max(0, Number(fee) || 0);
  const grandTotal = Math.max(0, subTotal - discNum + feeNum);
  const isCredit = paymentMethod.trim().toUpperCase() === 'CREDIT';
  const effectivePaid =
    paidInput !== ''
      ? Math.max(0, Number(paidInput) || 0)
      : isCredit
        ? 0
        : grandTotal;
  const changeAmount = Math.max(0, effectivePaid - grandTotal);
  const balanceAmount = Math.max(0, grandTotal - effectivePaid);
  const totalCartQty = useMemo(
    () => cart.reduce((sum, it) => sum + (Number(it.quantity) || 0), 0),
    [cart]
  );

  const getCartQtyForProduct = (productId: number) =>
    cart.reduce((sum, c) => (String(c.productId) === String(productId) ? sum + (Number(c.quantity) || 0) : sum), 0);

  const findProductForCartItem = (item: Pick<CartItem, 'productId' | 'productName'>): Product | undefined =>
    products.find(
      (p) =>
        String(p.id) === String(item.productId) ||
        String(p.name || '').trim().toLowerCase() === String(item.productName || '').trim().toLowerCase()
    );

  const getAvailableBaseStock = (product: Product): number => {
    const currentQty = Number(product.quantity) || 0;
    if (!isEditingCurrentMode || !editingOrder || isPurchase) return currentQty;
    const prevSoldBase = (editingOrder.items || []).reduce((sum, it) => {
      if (
        String(it.productId) === String(product.id) ||
        String(it.productName || '').trim().toLowerCase() === String(product.name || '').trim().toLowerCase()
      ) {
        return sum + (Number(it.quantity) || 0) * Math.max(1, Number(it.conversionFactor) || 1);
      }
      return sum;
    }, 0);
    return currentQty + prevSoldBase;
  };

  const getCartBaseUnitsForProduct = (product: Product, cartList: CartItem[] = cart): number =>
    cartList.reduce((sum, c) => {
      if (
        String(c.productId) === String(product.id) ||
        String(c.productName || '').trim().toLowerCase() === String(product.name || '').trim().toLowerCase()
      ) {
        return sum + (Number(c.quantity) || 0) * Math.max(1, Number(c.conversionFactor) || 1);
      }
      return sum;
    }, 0);

  const showOutOfStockDialog = (productName: string, unitName: string, availableQty: number) => {
    setStockAlertModal({
      open: true,
      productName,
      unitName: unitName || 'Pc',
      availableQty: Math.max(0, availableQty),
    });
  };

  const canSellAdditionalUnits = (
    product: Product,
    additionalBaseUnits: number,
    cartList: CartItem[] = cart
  ): boolean => {
    if (isPurchase || product.trackStock === false) return true;
    const available = getAvailableBaseStock(product);
    if (available <= 0) {
      showOutOfStockDialog(product.name, product.unit || 'Pc', 0);
      return false;
    }
    const inCartBase = getCartBaseUnitsForProduct(product, cartList);
    if (inCartBase + additionalBaseUnits > available) {
      showOutOfStockDialog(product.name, product.unit || 'Pc', available);
      return false;
    }
    return true;
  };

  const validateEntireCartStock = (): boolean => {
    if (isPurchase) return true;
    const requestedByProduct = new Map<string, { product: Product; requestedBase: number }>();
    for (const row of cart) {
      const prod = findProductForCartItem(row);
      if (!prod || prod.trackStock === false) continue;
      const key = String(prod.id);
      const units = (Number(row.quantity) || 0) * Math.max(1, Number(row.conversionFactor) || 1);
      const prev = requestedByProduct.get(key);
      requestedByProduct.set(key, {
        product: prod,
        requestedBase: (prev?.requestedBase || 0) + units,
      });
    }
    for (const { product, requestedBase } of requestedByProduct.values()) {
      const available = getAvailableBaseStock(product);
      if (available <= 0 || requestedBase > available) {
        showOutOfStockDialog(product.name, product.unit || 'Pc', available);
        return false;
      }
    }
    return true;
  };

  const addUnitToCart = (product: Product, unitOpt: UnitOption): boolean => {
    const neededBase = Math.max(1, Number(unitOpt.conversionFactor) || 1);
    if (!canSellAdditionalUnits(product, neededBase)) {
      return false;
    }
    const price = isPurchase ? unitOpt.purchasePrice : unitOpt.sellingPrice;
    setCart((prev) => {
      const idx = prev.findIndex(
        (c) =>
          String(c.productId) === String(product.id) &&
          c.unitName.toLowerCase() === unitOpt.unitName.toLowerCase()
      );
      if (idx >= 0) {
        return prev.map((row, i) => {
          if (i !== idx) return row;
          const nextQty = row.quantity + 1;
          const unitPrice = isPurchase ? row.purchasePrice : row.sellingPrice;
          return { ...row, quantity: nextQty, lineTotal: nextQty * unitPrice };
        });
      }
      return [
        ...prev,
        {
          productId: product.id,
          productName: product.name,
          barcode: product.barcode,
          unitName: unitOpt.unitName,
          conversionFactor: unitOpt.conversionFactor,
          quantity: 1,
          purchasePrice: isPurchase ? price : product.purchasePrice * unitOpt.conversionFactor,
          sellingPrice: isPurchase ? product.sellingPrice * unitOpt.conversionFactor : price,
          lineTotal: price,
        },
      ];
    });
    return true;
  };

  const handleProductClick = (p: Product) => {
    if (!isPurchase && p.trackStock !== false && getAvailableBaseStock(p) <= 0) {
      showOutOfStockDialog(p.name, p.unit || 'Pc', 0);
      return;
    }
    const opts = getProductUnitOptions(p);
    if (opts.length > 1) {
      setUnitPickerProduct(p);
    } else {
      addUnitToCart(p, opts[0]);
    }
  };

  const handleBarcodeScan = (code: string) => {
    const clean = code.trim().toLowerCase();
    if (!clean) return false;
    const found =
      products.find((p) => p.barcode.trim().toLowerCase() === clean) ||
      products.find((p) => p.name.trim().toLowerCase() === clean);
    if (found) {
      const opts = getProductUnitOptions(found);
      if (addUnitToCart(found, opts[0])) {
        onNotice(`"${found.name}" ထည့်သွင်းပြီးပါပြီ`, 'success');
      }
      return true;
    }
    return false;
  };

  const updateCartQty = (idx: number, delta: number) => {
    const targetRow = cart[idx];
    if (!targetRow) return;
    if (delta > 0 && !isPurchase) {
      const prod = findProductForCartItem(targetRow);
      if (prod && prod.trackStock !== false) {
        const deltaBase = delta * Math.max(1, Number(targetRow.conversionFactor) || 1);
        if (!canSellAdditionalUnits(prod, deltaBase)) {
          return;
        }
      }
    }
    setCart((prev) =>
      prev
        .map((row, i) => {
          if (i !== idx) return row;
          const nextQty = row.quantity + delta;
          if (nextQty <= 0) return null;
          const unitPrice = isPurchase ? row.purchasePrice : row.sellingPrice;
          return { ...row, quantity: nextQty, lineTotal: nextQty * unitPrice };
        })
        .filter(Boolean) as CartItem[]
    );
  };

  const openCartItemModal = (idx: number) => {
    const item = cart[idx];
    if (!item) return;
    setEditingCartIdx(idx);
    setEditItemQty(String(item.quantity));
    setEditItemPrice(String(isPurchase ? item.purchasePrice : item.sellingPrice));
    setEditItemSellingPrice(String(item.sellingPrice));
    setEditItemUnitName(item.unitName);
  };

  const openPriceEditor = (p: Product) => {
    setPriceEditProduct(p);
    setPriceBaseBuy(String(Number(p.purchasePrice) || 0));
    setPriceBaseSell(String(Number(p.sellingPrice) || 0));
    setPriceUnitTiers(
      (p.unitPrices || []).map((u) => ({
        unitName: u.unitName,
        conversionFactor: Math.max(1, Number(u.conversionFactor) || 1),
        purchasePrice: String(Number(u.purchasePrice) || 0),
        sellingPrice: String(Number(u.sellingPrice) || 0),
      }))
    );
  };

  const handleSaveProductPrices = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!priceEditProduct || !isPurchase) return;
    const nextBaseBuy = Math.max(0, Number(priceBaseBuy) || 0);
    const nextBaseSell = Math.max(0, Number(priceBaseSell) || 0);
    const nextTiers: UnitTier[] = priceUnitTiers.map((t) => ({
      unitName: t.unitName,
      conversionFactor: Math.max(1, Number(t.conversionFactor) || 1),
      purchasePrice: Math.max(0, Number(t.purchasePrice) || 0),
      sellingPrice: Math.max(0, Number(t.sellingPrice) || 0),
    }));

    setSavingProductPrices(true);
    const res = await saveProductItem({
      session,
      existingProduct: priceEditProduct,
      formValues: {
        name: priceEditProduct.name,
        groupName: priceEditProduct.groupName,
        barcode: priceEditProduct.barcode,
        unit: priceEditProduct.unit || 'Pc',
        purchasePrice: nextBaseBuy,
        sellingPrice: nextBaseSell,
        quantity: Number(priceEditProduct.quantity) || 0,
        alertQuantity: Number(priceEditProduct.alertQuantity) || 0,
        trackStock: priceEditProduct.trackStock !== false,
        expireDate: Number(priceEditProduct.expireDate) || 0,
        expireAlertDays: priceEditProduct.expireAlertDays ?? 30,
        imageUri: priceEditProduct.imageUri || '',
        unitPrices: nextTiers,
      },
    });
    setSavingProductPrices(false);

    if (!res.ok || !res.product) {
      onNotice(res.message || 'ဈေးနှုန်း သိမ်းဆည်း၍ မရပါ', 'error');
      return;
    }

    const updatedProd = res.product;
    const unitOpts = getProductUnitOptions(updatedProd);
    setCart((prev) =>
      prev.map((row) => {
        if (String(row.productId) !== String(updatedProd.id) && row.productName !== updatedProd.name) {
          return row;
        }
        const matched = unitOpts.find((u) => u.unitName.toLowerCase() === row.unitName.toLowerCase());
        if (!matched) return row;
        return {
          ...row,
          purchasePrice: matched.purchasePrice,
          sellingPrice: matched.sellingPrice,
          lineTotal: (Number(row.quantity) || 1) * matched.purchasePrice,
        };
      })
    );

    setPriceEditProduct(null);
    await onProductUpdated?.();
    onNotice(`"${updatedProd.name}" ဈေးနှုန်းများ ပြင်ဆင်ပြီးပါပြီ`, 'success');
  };

  const editingCartProduct = useMemo(() => {
    if (editingCartIdx === null) return null;
    const item = cart[editingCartIdx];
    if (!item) return null;
    return products.find((p) => String(p.id) === String(item.productId) || p.name === item.productName) || null;
  }, [editingCartIdx, cart, products]);

  const editingCartUnitOptions: UnitOption[] = useMemo(() => {
    if (editingCartIdx === null || !cart[editingCartIdx]) return [];
    const item = cart[editingCartIdx];
    if (editingCartProduct) return getProductUnitOptions(editingCartProduct);
    return [
      {
        unitName: item.unitName || 'Pc',
        conversionFactor: item.conversionFactor || 1,
        sellingPrice: Number(item.sellingPrice) || 0,
        purchasePrice: Number(item.purchasePrice) || 0,
      },
    ];
  }, [editingCartIdx, cart, editingCartProduct]);

  const handleApplyCartEdit = async () => {
    if (editingCartIdx === null) return;
    const qty = Math.max(0.01, Number(editItemQty) || 1);
    const price = Math.max(0, Number(editItemPrice) || 0);
    const sellPrice = isPurchase ? Math.max(0, Number(editItemSellingPrice) || 0) : price;
    const targetIdx = editingCartIdx;
    const targetProduct = editingCartProduct;
    const chosenUnit = editItemUnitName || cart[targetIdx]?.unitName || 'Pc';
    const chosenOpt = editingCartUnitOptions.find((u) => u.unitName === chosenUnit);
    const chosenFactor = Math.max(
      1,
      Number(chosenOpt ? chosenOpt.conversionFactor : cart[targetIdx]?.conversionFactor) || 1
    );

    if (!isPurchase && targetProduct && targetProduct.trackStock !== false) {
      const available = getAvailableBaseStock(targetProduct);
      const otherCartBase = cart.reduce((sum, row, i) => {
        if (i === targetIdx) return sum;
        if (
          String(row.productId) === String(targetProduct.id) ||
          String(row.productName || '').trim().toLowerCase() === String(targetProduct.name || '').trim().toLowerCase()
        ) {
          return sum + (Number(row.quantity) || 0) * Math.max(1, Number(row.conversionFactor) || 1);
        }
        return sum;
      }, 0);
      if (available <= 0 || otherCartBase + qty * chosenFactor > available) {
        showOutOfStockDialog(targetProduct.name, targetProduct.unit || 'Pc', available);
        return;
      }
    }

    setCart((prev) =>
      prev.map((row, i) => {
        if (i !== targetIdx) return row;
        const opt = editingCartUnitOptions.find((u) => u.unitName === editItemUnitName);
        const factor = opt ? opt.conversionFactor : row.conversionFactor || 1;
        return {
          ...row,
          quantity: qty,
          unitName: editItemUnitName || row.unitName,
          conversionFactor: factor,
          purchasePrice: isPurchase ? price : row.purchasePrice,
          sellingPrice: isPurchase ? sellPrice : price,
          lineTotal: qty * price,
        };
      })
    );
    setEditingCartIdx(null);

    if (isPurchase && targetProduct) {
      const baseUnitName = (targetProduct.unit || 'Pc').trim().toLowerCase();
      const chosenLower = chosenUnit.trim().toLowerCase();
      const isBaseUnit = chosenLower === baseUnitName;
      const existingOpt = getProductUnitOptions(targetProduct).find(
        (u) => u.unitName.trim().toLowerCase() === chosenLower
      );
      const changed =
        !existingOpt ||
        Number(existingOpt.purchasePrice) !== price ||
        Number(existingOpt.sellingPrice) !== sellPrice;

      if (changed) {
        const nextBaseBuy = isBaseUnit ? price : Number(targetProduct.purchasePrice) || 0;
        const nextBaseSell = isBaseUnit ? sellPrice : Number(targetProduct.sellingPrice) || 0;
        const nextTiers = (targetProduct.unitPrices || []).map((u) =>
          u.unitName.trim().toLowerCase() === chosenLower
            ? { ...u, purchasePrice: price, sellingPrice: sellPrice }
            : u
        );
        const res = await saveProductItem({
          session,
          existingProduct: targetProduct,
          formValues: {
            name: targetProduct.name,
            groupName: targetProduct.groupName,
            barcode: targetProduct.barcode,
            unit: targetProduct.unit || 'Pc',
            purchasePrice: nextBaseBuy,
            sellingPrice: nextBaseSell,
            quantity: Number(targetProduct.quantity) || 0,
            alertQuantity: Number(targetProduct.alertQuantity) || 0,
            trackStock: targetProduct.trackStock !== false,
            expireDate: Number(targetProduct.expireDate) || 0,
            expireAlertDays: targetProduct.expireAlertDays ?? 30,
            imageUri: targetProduct.imageUri || '',
            unitPrices: nextTiers,
          },
        });
        if (res.ok) {
          await onProductUpdated?.();
        }
      }
    }
  };

  const resetCartForm = () => {
    setCart([]);
    setPartyName('Not Register');
    setDiscount('');
    setFee('');
    setPaidInput('');
    setNote('');
    onClearEditingOrder();
  };

  const openCheckoutModal = () => {
    if (isCashier && isPurchase) {
      onNotice('Cashier အကောင့်ဖြင့် အဝယ်စာရင်းသွင်းခွင့် မရှိပါ', 'error');
      return;
    }
    if (cart.length === 0) {
      onNotice('Cart ထဲ ပစ္စည်းအနည်းဆုံး ၁ မျိုး ထည့်ပါ', 'warning');
      return;
    }
    if (!validateEntireCartStock()) {
      return;
    }
    setCompletedOrder(null);
    setCheckoutStep('payment');
    setCheckoutModalOpen(true);
  };

  const handleFinishCheckout = () => {
    setCheckoutModalOpen(false);
    setCompletedOrder(null);
    setCheckoutStep('payment');
    setMobileStep('products');
  };

  const handleSendReceipt = async () => {
    if (!completedOrder) return;
    setSendingReceipt(true);
    try {
      const v = completedOrder.voucher;
      const rNo = v.receiptNo || completedOrder.clientOrderId || '';
      const ts = Number(v.timestamp || completedOrder.createdAt || Date.now());
      const items = extractOrderItemsSafe(completedOrder);
      const totalAmt = Number(v.totalAmount) || 0;
      const paidAmt = Number(v.paidAmount ?? totalAmt) || 0;
      const balAmt = Number(v.balanceAmount) || 0;
      const chgAmt = Number(v.changeAmount) || 0;

      const lines = [
        `${session.businessName || 'UN Mobile Pos'}`,
        `${v.isPurchase ? 'အဝယ်ပြေစာ' : 'အရောင်းပြေစာ'} #${rNo}`,
        `Date: ${formatDateTimeDisplay(ts)}`,
        `${v.isPurchase ? 'Supplier' : 'Customer'}: ${v.customerName || 'Not Register'}`,
        '--------------------',
        ...items.map(
          (it, idx) =>
            `${idx + 1}. ${it.productName} (${it.quantity} ${it.unitName}) - ${Number(it.lineTotal).toLocaleString()} ${currency}`
        ),
        '--------------------',
        `စုစုပေါင်း: ${fmtMoney(totalAmt)}`,
        `ပေးငွေ: ${fmtMoney(paidAmt)}`,
        ...(chgAmt > 0 ? [`အမ်းငွေ: ${fmtMoney(chgAmt)}`] : []),
        ...(balAmt > 0 ? [`ကျန်ငွေ: ${fmtMoney(balAmt)}`] : []),
      ];
      const textSummary = lines.join('\n');

      const cfg = getReceiptSettings(session);
      const canvas = renderReceiptToThermalCanvas(completedOrder, cfg);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));

      const nav = navigator as Navigator & {
        canShare?: (data: ShareData) => boolean;
      };

      if (blob && nav.share) {
        const file = new File([blob], `receipt-${rNo || Date.now()}.png`, { type: 'image/png' });
        if (nav.canShare && nav.canShare({ files: [file] })) {
          await nav.share({
            title: `Receipt #${rNo}`,
            text: textSummary,
            files: [file],
          });
          onNotice('ပြေစာ ပေးပို့ပြီးပါပြီ', 'success');
          return;
        }
        await nav.share({
          title: `Receipt #${rNo}`,
          text: textSummary,
        });
        onNotice('ပြေစာ ပေးပို့ပြီးပါပြီ', 'success');
        return;
      }

      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(textSummary).catch(() => {});
      }
      if (blob) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `receipt-${rNo || Date.now()}.png`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      onNotice('ပြေစာပုံ Download လုပ်ပြီး စာသားကို Copy ကူးပြီးပါပြီ', 'success');
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') return;
      onNotice('ပြေစာပေးပို့၍ မရပါ', 'warning');
    } finally {
      setSendingReceipt(false);
    }
  };

  const handleSaveOrder = async () => {
    if (isCashier && isPurchase) {
      onNotice('Cashier အကောင့်ဖြင့် အဝယ်စာရင်းသွင်းခွင့် မရှိပါ', 'error');
      return;
    }
    if (cart.length === 0) {
      onNotice('Cart ထဲ ပစ္စည်းအနည်းဆုံး ၁ မျိုး ထည့်ပါ', 'warning');
      return;
    }
    if (!validateEntireCartStock()) {
      setCheckoutModalOpen(false);
      return;
    }
    setSaving(true);
    let savedOrder: OrderRecord | null = null;

    if (isEditingCurrentMode && editingOrder) {
      const res = await updatePosOrderRecord({
        session,
        existingOrder: editingOrder,
        items: cart,
        customerName: partyName,
        paymentMethod,
        discount: discNum,
        fee: feeNum,
        paidAmount: paidInput === '' ? null : paidInput,
        note,
      });
      if (!res.ok || !res.order) {
        setSaving(false);
        onNotice(res.message || 'ပြေစာပြင်ဆင်၍ မရပါ', 'error');
        return;
      }
      savedOrder = res.order;
    } else {
      const res = await createOfflinePosOrder({
        session,
        cartItems: cart,
        paymentMethod,
        customerName: partyName,
        discount: discNum,
        fee: feeNum,
        paidAmount: paidInput === '' ? null : paidInput,
        note,
        isPurchase,
      });
      if (!res.ok || !res.order) {
        setSaving(false);
        onNotice(res.message || 'ဘောင်ချာသိမ်း၍ မရပါ', 'error');
        return;
      }
      savedOrder = res.order;
      if (navigator.onLine) {
        syncPendingOrders(session).catch(() => {});
      }
    }

    setSaving(false);
    resetCartForm();
    if (savedOrder) {
      setCompletedOrder(savedOrder);
      setCheckoutStep('success');
      setCheckoutModalOpen(true);
      await onOrderSaved(savedOrder);
    }
  };

  const checkoutActionLabel = isEditingCurrentMode
    ? 'ပြင်ဆင်ချက် သိမ်းမည်'
    : isCredit
      ? 'Pay and Later'
      : 'ရှင်းမည်';

  if (isCashier && isPurchase) {
    return (
      <section className="max-w-lg mx-auto bg-white rounded-2xl border border-slate-200 shadow-sm p-8 text-center space-y-2">
        <div className="text-3xl">🔒</div>
        <h2 className="font-bold text-base text-slate-900">ဝင်ရောက်ခွင့် မရှိပါ</h2>
        <p className="text-xs text-slate-500">
          Cashier အကောင့်ဖြင့် အရောင်း (POS) ကိုသာ အသုံးပြုနိုင်ပါသည်။
        </p>
      </section>
    );
  }

  return (
    <div className="space-y-3">
      {/* Top APK-Style Cart Status Card (mobile 2-step) */}
      <div className="lg:hidden bg-white rounded-2xl border border-slate-200 shadow-2xs p-3 flex items-center justify-between gap-3">
        {mobileStep === 'voucher' ? (
          <>
            <button
              type="button"
              onClick={() => setMobileStep('products')}
              className="px-3 py-2 rounded-xl bg-[#F0ECFC] text-[#3B1F9F] text-xs font-bold flex items-center gap-1.5 min-h-[42px]"
            >
              ← ပစ္စည်းထပ်ရွေးမည်
            </button>
            <div className="text-center">
              <div className="font-extrabold text-sm text-slate-900">
                {isPurchase ? 'အဝယ် ဘောက်ချာ' : 'Voucher Detail'}
              </div>
              <div className="text-[11px] text-slate-500 tabular-nums">
                {cart.length} မျိုး • {fmtMoney(grandTotal)}
              </div>
            </div>
            <div className="w-10" />
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={() => setMobileStep('voucher')}
              className="flex items-center gap-3 min-w-0 flex-1 text-left rounded-xl px-1.5 py-1 hover:bg-[#F0ECFC]/70 active:scale-[0.99] transition"
            >
              <div className="w-11 h-11 rounded-full bg-[#F2F0F7] text-[#3B1F9F] flex items-center justify-center text-lg shrink-0">
                {isPurchase ? '📥' : '🛒'}
              </div>
              <div className="min-w-0">
                <div className="font-extrabold text-sm text-slate-900 truncate tabular-nums">
                  စုစုပေါင်း: {fmtMoney(grandTotal)}
                </div>
                <div className="text-xs text-slate-500 tabular-nums">
                  {cart.length} Item ({totalCartQty} qty)
                  {isEditingCurrentMode ? ` • ✏️ ${editingReceiptNo}` : ''}
                </div>
              </div>
            </button>
            <button
              type="button"
              onClick={() => setMobileStep('voucher')}
              aria-label="Go to Voucher"
              className="w-11 h-11 rounded-full bg-[#3B1F9F] hover:bg-[#2E1680] text-white font-bold text-lg flex items-center justify-center shadow shrink-0"
            >
              ✓
            </button>
          </>
        )}
      </div>

      {/* Main Two-Column APK POS Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left / Step 1: Product Selection */}
        <div
          className={`${
            mobileStep === 'voucher' ? 'hidden lg:block' : 'block'
          } lg:col-span-7 xl:col-span-8 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden`}
        >
          <div className="px-3.5 sm:px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="font-bold text-sm sm:text-base text-slate-900">
                {isPurchase ? 'အဝယ် (Purchase POS)' : 'အရောင်း (POS)'}
              </h2>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#F0ECFC] text-[#3B1F9F] tabular-nums">
                {filteredProducts.length}
              </span>
              {isEditingCurrentMode && (
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800">
                  ✏️ Edit: {editingReceiptNo}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && search.trim()) {
                    e.preventDefault();
                    if (handleBarcodeScan(search)) setSearch('');
                  }
                }}
                placeholder="ပစ္စည်း / Barcode (Enter)..."
                className="flex-1 sm:w-56 px-3.5 py-2 sm:py-1.5 rounded-xl border border-slate-300 bg-slate-50 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#3B1F9F]"
              />

              <div className="inline-flex rounded-xl bg-[#F2F0F7] p-1 border border-slate-200 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setViewMode('grid');
                    localStorage.setItem('unpos_pos_view_mode', 'grid');
                  }}
                  className={`px-2.5 py-1.5 sm:py-1 rounded-lg text-xs font-bold ${
                    viewMode === 'grid' ? 'bg-white text-[#3B1F9F] shadow-2xs' : 'text-slate-600'
                  }`}
                >
                  ⊞ Grid
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setViewMode('list');
                    localStorage.setItem('unpos_pos_view_mode', 'list');
                  }}
                  className={`px-2.5 py-1.5 sm:py-1 rounded-lg text-xs font-bold ${
                    viewMode === 'list' ? 'bg-white text-[#3B1F9F] shadow-2xs' : 'text-slate-600'
                  }`}
                >
                  ☰ List
                </button>
              </div>
            </div>
          </div>

          <div className="px-3.5 sm:px-4 py-2.5 bg-slate-50/70 border-b border-slate-200 flex items-center gap-1.5 overflow-x-auto scrollbar-thin">
            {groupNames.map((grp) => {
              const selected = selectedGroup === grp;
              const cnt =
                grp === 'ALL'
                  ? products.length
                  : products.filter((p) => String(p.groupName || '').trim() === grp).length;
              const label = grp === 'ALL' ? `အားလုံး (${cnt})` : `${grp} (${cnt})`;
              return (
                <button
                  key={grp}
                  type="button"
                  onClick={() => setSelectedGroup(grp)}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold shrink-0 transition ${
                    selected
                      ? 'bg-[#3B1F9F] text-white shadow-2xs'
                      : 'bg-[#F2F0F7] hover:bg-[#D3C2FE]/50 text-slate-700'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <div className="p-3 sm:p-3.5 max-h-[62vh] lg:max-h-[70vh] overflow-y-auto scrollbar-thin bg-slate-50/30">
            {filteredProducts.length === 0 ? (
              <div className="text-center py-12 text-xs text-slate-400">
                {isPurchase ? 'ကုန်ပစ္စည်း မတွေ့ပါ' : 'ပစ္စည်း မတွေ့ပါ'}
              </div>
            ) : viewMode === 'list' ? (
              <div className="rounded-2xl border border-slate-200 divide-y divide-slate-100 bg-white">
                {filteredProducts.map((p) => {
                  const unitOpts = getProductUnitOptions(p);
                  const imgSrc = resolveProductImageUrl(p.imageUri);
                  const inCartQty = getCartQtyForProduct(p.id);
                  return (
                    <div
                      key={p.productKey}
                      className="p-3 flex items-center justify-between gap-2.5 hover:bg-[#F0ECFC]/35 transition"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-11 h-11 rounded-xl bg-[#D3C2FE]/45 flex items-center justify-center overflow-hidden shrink-0 relative">
                          {imgSrc ? (
                            <img src={imgSrc} alt={p.name} className="w-full h-full object-cover" />
                          ) : (
                            <span className="text-lg">📦</span>
                          )}
                          {inCartQty > 0 && (
                            <span className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-[#3B1F9F] text-white text-[10px] font-bold flex items-center justify-center shadow tabular-nums">
                              {inCartQty}
                            </span>
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="font-bold text-xs sm:text-sm text-slate-900 truncate">{p.name}</div>
                          <div className="text-[11px] text-slate-500 tabular-nums">
                            {isPurchase ? (
                              `လက်ကျန်: ${p.quantity} ${p.unit} • ဝယ်: ${Number(p.purchasePrice).toLocaleString()} • ရောင်း: ${Number(p.sellingPrice).toLocaleString()}`
                            ) : (
                              <span className={p.trackStock !== false && getAvailableBaseStock(p) <= 0 ? 'text-rose-600 font-bold' : ''}>
                                Stock: {p.quantity} {p.unit}
                                {p.trackStock !== false && getAvailableBaseStock(p) <= 0 ? ' (ကုန်နေ)' : ''}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap justify-end shrink-0">
                        {unitOpts.map((u) => (
                          <button
                            key={u.unitName}
                            type="button"
                            onClick={() => addUnitToCart(p, u)}
                            className={`px-2.5 py-1.5 rounded-xl font-bold text-xs min-h-[38px] tabular-nums ${
                              !isPurchase && p.trackStock !== false && getAvailableBaseStock(p) <= 0
                                ? 'bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200'
                                : 'bg-[#F0ECFC] hover:bg-[#D3C2FE]/60 text-[#3B1F9F]'
                            }`}
                          >
                            {u.unitName} • {Number(isPurchase ? u.purchasePrice : u.sellingPrice).toLocaleString()}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="grid grid-cols-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-2.5">
                {filteredProducts.map((p) => {
                  const imgSrc = resolveProductImageUrl(p.imageUri);
                  const inCartQty = getCartQtyForProduct(p.id);
                  const displayPrice = isPurchase ? p.purchasePrice : p.sellingPrice;
                  const isOutOfStock = !isPurchase && p.trackStock !== false && getAvailableBaseStock(p) <= 0;
                  return (
                    <button
                      key={p.productKey}
                      type="button"
                      onClick={() => handleProductClick(p)}
                      className={`group bg-white rounded-2xl border ${
                        inCartQty > 0
                          ? 'border-[#3B1F9F] ring-1 ring-[#3B1F9F]/25'
                          : isOutOfStock
                            ? 'border-rose-200'
                            : 'border-slate-200'
                      } hover:border-[#3B1F9F] hover:shadow-sm active:scale-[0.97] transition overflow-hidden flex flex-col text-left`}
                    >
                      <div className="w-full aspect-square bg-[#D3C2FE]/45 flex items-center justify-center overflow-hidden relative">
                        {imgSrc ? (
                          <img
                            src={imgSrc}
                            alt={p.name}
                            className={`w-full h-full object-cover group-hover:scale-105 transition-transform duration-200 ${
                              isOutOfStock ? 'opacity-65' : ''
                            }`}
                          />
                        ) : (
                          <span className={`text-2xl sm:text-3xl text-[#533B78]/70 ${isOutOfStock ? 'opacity-60' : ''}`}>
                            📦
                          </span>
                        )}
                        <span
                          className={`absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-md bg-white/95 text-[10px] font-bold tabular-nums ${
                            Number(p.quantity) <= 0 ? 'text-rose-600' : 'text-slate-700'
                          } shadow-2xs`}
                        >
                          {p.quantity}
                        </span>
                        {isOutOfStock && inCartQty === 0 && (
                          <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-md bg-rose-600 text-white text-[9px] font-extrabold shadow-2xs">
                            ကုန်နေ
                          </span>
                        )}
                        {inCartQty > 0 && (
                          <span className="absolute top-1.5 right-1.5 min-w-[22px] h-[22px] px-1.5 rounded-full bg-[#3B1F9F] text-white text-[11px] font-extrabold flex items-center justify-center shadow tabular-nums">
                            {inCartQty}
                          </span>
                        )}
                        <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded-md bg-white/95 text-[10px] font-extrabold text-[#3B1F9F] shadow-2xs tabular-nums">
                          {Number(displayPrice).toLocaleString()}
                        </span>
                      </div>
                      <div className={`w-full px-2 py-2 text-center ${isOutOfStock ? 'bg-rose-900/90' : 'bg-[#533B78]'}`}>
                        <div className="font-bold text-[11px] sm:text-xs text-white truncate leading-tight">
                          {p.name}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right / Step 2: APK Lavender Voucher Detail & Checkout */}
        <aside
          className={`${
            mobileStep === 'voucher' ? 'block' : 'hidden lg:block'
          } lg:col-span-5 xl:col-span-4 lg:sticky lg:top-20 space-y-3`}
        >
          {isEditingCurrentMode && (
            <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-between gap-2 text-xs">
              <div className="min-w-0">
                <div className="font-bold text-amber-900">
                  {isPurchase ? '✏️ အဝယ်ပြေစာ ပြင်ဆင်နေပါသည်' : '✏️ အရောင်းပြေစာ ပြင်ဆင်နေပါသည်'}
                </div>
                <div className="font-mono text-[11px] text-amber-700 truncate">{editingReceiptNo}</div>
              </div>
              <button
                type="button"
                onClick={resetCartForm}
                className="px-3 py-1.5 rounded-xl bg-white border border-amber-300 text-amber-900 font-bold hover:bg-amber-100 shrink-0"
              >
                မပြင်တော့ပါ
              </button>
            </div>
          )}

          {/* APK Lavender Receipt Info Card (#F0ECFC) */}
          <div className="bg-[#F0ECFC] rounded-2xl border border-[#D3C2FE] p-3.5 sm:p-4 space-y-2.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-extrabold text-sm text-[#3B1F9F]">
                {isPurchase ? '📥 အဝယ်ပြေစာ အချက်အလက်' : '🧾 ပြေစာအချက်အလက်'}
              </span>
              {cart.length > 0 && (
                <button
                  type="button"
                  onClick={resetCartForm}
                  className="text-xs font-bold text-rose-600 hover:underline"
                >
                  🗑️ ရှင်းလင်းမည်
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={barcodeInput}
                onChange={(e) => setBarcodeInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    if (handleBarcodeScan(barcodeInput)) {
                      setBarcodeInput('');
                    } else if (barcodeInput.trim()) {
                      onNotice('Barcode ဖြင့် ပစ္စည်းမတွေ့ပါ', 'warning');
                    }
                  }
                }}
                placeholder="Barcode / ကုဒ်ဖြင့် ထည့်ရန် (Enter)..."
                className="flex-1 px-3 py-2 rounded-xl border border-[#D3C2FE] bg-white text-sm sm:text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#3B1F9F]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  {isPurchase ? 'ကုန်သွင်းသူ (Supplier)' : 'ဈေးဝယ်သူ (Customer)'}
                </label>
                <select
                  value={partyName}
                  onChange={(e) => setPartyName(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl border border-[#D3C2FE] text-sm sm:text-xs bg-white"
                >
                  <option value="Not Register">Not Register</option>
                  {partyOptions.map((c) => (
                    <option key={c.id} value={c.name}>
                      {c.name}
                      {!isPurchase && c.phone ? ` (${c.phone})` : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">ငွေပေးချေမှု</label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl border border-[#D3C2FE] text-sm sm:text-xs bg-white"
                >
                  {paymentOptions.map((pm) => (
                    <option key={pm} value={pm}>
                      {pm}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <button
                type="button"
                onClick={() => setExtraOpen((v) => !v)}
                className="w-full py-2 px-3 rounded-xl bg-white/85 hover:bg-white border border-[#D3C2FE] text-[#3B1F9F] font-bold text-xs"
              >
                {extraOpen ? '▲ Discount / Note ပိတ်မည်' : '▼ Discount / Note ထည့်မည်'}
              </button>
            </div>

            {extraOpen && (
              <div className="space-y-2 pt-1">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">လျှော့ဈေး (Discount)</label>
                    <input
                      type="number"
                      min="0"
                      value={discount}
                      onChange={(e) => setDiscount(e.target.value)}
                      placeholder="0"
                      className="w-full px-2.5 py-2 rounded-xl border border-[#D3C2FE] bg-white text-sm sm:text-xs tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">အပိုကြေး (Fee)</label>
                    <input
                      type="number"
                      min="0"
                      value={fee}
                      onChange={(e) => setFee(e.target.value)}
                      placeholder="0"
                      className="w-full px-2.5 py-2 rounded-xl border border-[#D3C2FE] bg-white text-sm sm:text-xs tabular-nums"
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">မှတ်ချက် (Note)</label>
                  <input
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="မှတ်ချက်"
                    className="w-full px-2.5 py-2 rounded-xl border border-[#D3C2FE] bg-white text-sm sm:text-xs"
                  />
                </div>
              </div>
            )}
          </div>

          {/* APK Itemized Table & Cart List */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 grid grid-cols-12 gap-1 text-[11px] font-bold text-slate-600">
              <div className="col-span-6">အမည် ({cart.length} မျိုး)</div>
              <div className="col-span-3 text-center">ဦးရေ</div>
              <div className="col-span-3 text-right">သင့်ငွေ</div>
            </div>

            <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto scrollbar-thin">
              {cart.length === 0 ? (
                <div className="text-xs text-slate-400 py-10 text-center">ပစ္စည်းမရွေးရသေးပါ</div>
              ) : (
                cart.map((c, i) => {
                  const unitPrice = isPurchase ? c.purchasePrice : c.sellingPrice;
                  return (
                    <div
                      key={`${c.productId}_${c.unitName}_${i}`}
                      className="px-3 py-2.5 grid grid-cols-12 gap-1 items-center text-xs hover:bg-[#F0ECFC]/30"
                    >
                      <button
                        type="button"
                        onClick={() => openCartItemModal(i)}
                        className="col-span-6 text-left min-w-0 pr-1"
                      >
                        <div className="font-bold text-slate-900 truncate">{c.productName}</div>
                        <div className="text-[11px] text-slate-500 tabular-nums">
                          {Number(unitPrice).toLocaleString()} •{' '}
                          <span className="text-[#3B1F9F] font-semibold">{c.unitName}</span>
                        </div>
                      </button>
                      <div className="col-span-3 flex items-center justify-center gap-1">
                        <button
                          type="button"
                          onClick={() => updateCartQty(i, -1)}
                          className="w-7 h-7 rounded-lg bg-[#F2F0F7] hover:bg-[#D3C2FE] text-[#3B1F9F] font-bold"
                        >
                          -
                        </button>
                        <span className="font-extrabold min-w-[18px] text-center tabular-nums">
                          {c.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateCartQty(i, 1)}
                          className="w-7 h-7 rounded-lg bg-[#F2F0F7] hover:bg-[#D3C2FE] text-[#3B1F9F] font-bold"
                        >
                          +
                        </button>
                      </div>
                      <div className="col-span-3 text-right font-extrabold text-slate-900 tabular-nums">
                        {Number(c.lineTotal).toLocaleString()}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="p-3.5 bg-white border-t border-slate-200 space-y-2">
              {(discNum > 0 || feeNum > 0) && (
                <>
                  <div className="flex items-center justify-between text-xs text-slate-600 px-1 tabular-nums">
                    <span>Subtotal</span>
                    <span>{fmtMoney(subTotal)}</span>
                  </div>
                  {discNum > 0 && (
                    <div className="flex items-center justify-between text-xs text-rose-600 px-1 tabular-nums">
                      <span>Discount</span>
                      <span>-{fmtMoney(discNum)}</span>
                    </div>
                  )}
                  {feeNum > 0 && (
                    <div className="flex items-center justify-between text-xs text-slate-600 px-1 tabular-nums">
                      <span>Fee</span>
                      <span>+{fmtMoney(feeNum)}</span>
                    </div>
                  )}
                </>
              )}

              <div className="flex items-center justify-between font-extrabold text-sm sm:text-base px-1 pb-1 tabular-nums">
                <span className="text-slate-800">စုစုပေါင်း</span>
                <span className="text-[#3B1F9F]">{fmtMoney(grandTotal)}</span>
              </div>

              <button
                type="button"
                disabled={saving || cart.length === 0}
                onClick={openCheckoutModal}
                className={`w-full py-3 rounded-xl ${
                  isEditingCurrentMode ? 'bg-amber-600 hover:bg-amber-700' : 'bg-[#3B1F9F] hover:bg-[#2E1680]'
                } disabled:opacity-40 text-white font-bold text-sm shadow-sm transition tabular-nums`}
              >
                ✓ {checkoutActionLabel} {fmtMoney(grandTotal)}
              </button>
            </div>
          </div>
        </aside>
      </div>

      {/* Multi-Unit Picker Modal */}
      {unitPickerProduct && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-xs rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between bg-[#F0ECFC]">
              <div className="font-bold text-sm text-[#3B1F9F] truncate pr-2">
                {unitPickerProduct.name}
              </div>
              <button
                type="button"
                onClick={() => setUnitPickerProduct(null)}
                className="w-8 h-8 rounded-lg hover:bg-white/80 text-slate-600 font-bold flex items-center justify-center"
              >
                ✕
              </button>
            </div>
            <div className="p-3.5 space-y-2">
              <div className="text-xs text-slate-500 mb-1">
                {isPurchase ? 'အဝယ် ယူနစ် ရွေးချယ်ပါ:' : 'ယူနစ် ရွေးချယ်ပါ:'}
              </div>
              {getProductUnitOptions(unitPickerProduct).map((opt) => (
                <button
                  key={opt.unitName}
                  type="button"
                  onClick={() => {
                    addUnitToCart(unitPickerProduct, opt);
                    setUnitPickerProduct(null);
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 hover:bg-[#F0ECFC] border border-slate-200 hover:border-[#3B1F9F] flex items-center justify-between text-xs sm:text-sm transition"
                >
                  <span className="font-bold text-slate-800">{opt.unitName}</span>
                  <span className="font-bold text-[#3B1F9F] tabular-nums">
                    {fmtMoney(isPurchase ? opt.purchasePrice : opt.sellingPrice)}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Cart Line Item Edit Modal */}
      {editingCartIdx !== null && cart[editingCartIdx] && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-sm rounded-3xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-[#F0ECFC]">
              <div className="min-w-0 pr-2">
                <div className="text-[11px] font-bold text-[#3B1F9F]">
                  {isPurchase ? 'အဝယ်ပစ္စည်း ပြင်ဆင်ရန်' : 'ကုန်ပစ္စည်း ပြင်ဆင်ရန်'}
                </div>
                <div className="font-bold text-sm text-slate-900 truncate">
                  {cart[editingCartIdx].productName}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingCartIdx(null)}
                className="w-8 h-8 rounded-xl hover:bg-white/80 text-slate-600 font-bold flex items-center justify-center"
              >
                ✕
              </button>
            </div>

            <div className="p-5 space-y-4">
              {editingCartUnitOptions.length > 1 && (
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-xs font-bold text-slate-600">ယူနစ် (Unit)</span>
                    {isPurchase && editingCartProduct && (
                      <button
                        type="button"
                        onClick={() => {
                          const target = editingCartProduct;
                          setEditingCartIdx(null);
                          openPriceEditor(target);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-[11px] font-bold"
                      >
                        🏷️ ဈေးနှုန်းပြင်မယ်
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {editingCartUnitOptions.map((u) => {
                      const active = u.unitName === editItemUnitName;
                      const pVal = isPurchase ? u.purchasePrice : u.sellingPrice;
                      return (
                        <button
                          key={u.unitName}
                          type="button"
                          onClick={() => {
                            setEditItemUnitName(u.unitName);
                            setEditItemPrice(String(pVal));
                            setEditItemSellingPrice(String(u.sellingPrice));
                          }}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${
                            active
                              ? 'bg-[#3B1F9F] text-white border-[#3B1F9F]'
                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-[#F0ECFC]'
                          }`}
                        >
                          {u.unitName} ({Number(pVal).toLocaleString()})
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className={`grid ${isPurchase ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-2'} gap-3`}>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">အရေအတွက် (Qty)</label>
                  <input
                    type="number"
                    min="0.01"
                    step="any"
                    value={editItemQty}
                    onChange={(e) => setEditItemQty(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-bold text-center tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    {isPurchase ? `ဝယ်ဈေး (${currency})` : `တစ်ခုဈေး (${currency})`}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={editItemPrice}
                    onChange={(e) => setEditItemPrice(e.target.value)}
                    placeholder="0"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-bold text-right tabular-nums"
                  />
                </div>
                {isPurchase && (
                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">
                      ရောင်းဈေး ({currency})
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={editItemSellingPrice}
                      onChange={(e) => setEditItemSellingPrice(e.target.value)}
                      placeholder="0"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-bold text-right tabular-nums"
                    />
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    const idx = editingCartIdx;
                    setCart((prev) => prev.filter((_, i) => i !== idx));
                    setEditingCartIdx(null);
                  }}
                  className="px-3.5 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold"
                >
                  🗑️ ဖယ်ရှားမည်
                </button>
                <button
                  type="button"
                  onClick={handleApplyCartEdit}
                  className="flex-1 py-2.5 rounded-xl bg-[#3B1F9F] hover:bg-[#2E1680] text-white text-xs sm:text-sm font-bold"
                >
                  ✓ သိမ်းဆည်းမည်
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Multi-Unit Purchase & Selling Price Editor Modal */}
      {isPurchase && priceEditProduct && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-3xl shadow-2xl border border-slate-200 overflow-hidden max-h-[90vh] flex flex-col">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-[#F0ECFC]">
              <div className="min-w-0 pr-2">
                <div className="text-[11px] font-bold text-[#3B1F9F]">🏷️ ဝယ်ဈေး / ရောင်းဈေး ပြင်ဆင်ရန်</div>
                <div className="font-extrabold text-sm text-slate-900 truncate">{priceEditProduct.name}</div>
              </div>
              <button
                type="button"
                onClick={() => setPriceEditProduct(null)}
                className="w-8 h-8 rounded-xl hover:bg-white/80 text-slate-600 font-bold flex items-center justify-center"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveProductPrices} className="p-5 space-y-4 overflow-y-auto scrollbar-thin">
              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
                <div className="font-bold text-xs text-slate-800">
                  အခြေခံယူနစ်: <span className="text-[#3B1F9F]">{priceEditProduct.unit || 'Pc'}</span>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      ဝယ်ဈေး ({currency})
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={priceBaseBuy}
                      onChange={(e) => setPriceBaseBuy(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-bold text-right tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      ရောင်းဈေး ({currency})
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={priceBaseSell}
                      onChange={(e) => setPriceBaseSell(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-bold text-right tabular-nums"
                    />
                  </div>
                </div>
              </div>

              {priceUnitTiers.length > 0 && (
                <div className="space-y-2.5">
                  <div className="text-xs font-bold text-slate-700">Multi-Unit ဈေးနှုန်းများ</div>
                  {priceUnitTiers.map((tier, idx) => (
                    <div
                      key={`${tier.unitName}_${idx}`}
                      className="p-3.5 rounded-2xl bg-[#F0ECFC]/45 border border-[#D3C2FE] space-y-2.5"
                    >
                      <div className="flex items-center justify-between text-xs font-bold text-[#3B1F9F]">
                        <span>{tier.unitName}</span>
                        <span className="text-[11px] text-slate-600 tabular-nums">
                          1 {tier.unitName} = {tier.conversionFactor} {priceEditProduct.unit || 'Pc'}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 mb-1">
                            ဝယ်ဈေး ({currency})
                          </label>
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={tier.purchasePrice}
                            onChange={(e) =>
                              setPriceUnitTiers((prev) =>
                                prev.map((r, i) => (i === idx ? { ...r, purchasePrice: e.target.value } : r))
                              )
                            }
                            className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-bold text-right tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 mb-1">
                            ရောင်းဈေး ({currency})
                          </label>
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={tier.sellingPrice}
                            onChange={(e) =>
                              setPriceUnitTiers((prev) =>
                                prev.map((r, i) => (i === idx ? { ...r, sellingPrice: e.target.value } : r))
                              )
                            }
                            className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-bold text-right tabular-nums"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setPriceEditProduct(null)}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs sm:text-sm font-bold"
                >
                  မလုပ်တော့ပါ
                </button>
                <button
                  type="submit"
                  disabled={savingProductPrices}
                  className="flex-1 py-2.5 rounded-xl bg-[#3B1F9F] hover:bg-[#2E1680] disabled:opacity-50 text-white text-xs sm:text-sm font-bold"
                >
                  {savingProductPrices ? 'သိမ်းနေပါသည်...' : '✓ ဈေးနှုန်း သိမ်းမည်'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Checkout Payment & Success Animated Modal */}
      {checkoutModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-5">
          <div className="bg-white w-full max-w-md rounded-3xl shadow-2xl border border-slate-200 overflow-hidden">
            {checkoutStep === 'payment' ? (
              <>
                <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-[#F0ECFC]">
                  <div>
                    <div className="text-[11px] font-bold text-[#3B1F9F]">
                      {isPurchase ? '📥 အဝယ် ငွေရှင်းရန်' : '💳 အရောင်း ငွေရှင်းရန်'}
                    </div>
                    <h3 className="font-extrabold text-base text-slate-900">
                      {partyName} • {paymentMethod}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCheckoutModalOpen(false)}
                    className="w-8 h-8 rounded-xl hover:bg-white/80 text-slate-600 font-bold flex items-center justify-center"
                  >
                    ✕
                  </button>
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    checkoutPaidInputRef.current?.blur();
                  }}
                  className="p-5 space-y-3"
                >
                  <div className="rounded-2xl bg-[#F0ECFC] border border-[#D3C2FE] px-4 py-3 text-center">
                    <div className="text-xs font-bold text-slate-600">စုစုပေါင်း ကျသင့်ငွေ</div>
                    <div className="text-2xl font-extrabold text-[#3B1F9F] mt-0.5 tabular-nums">
                      {fmtMoney(grandTotal)}
                    </div>
                  </div>

                  {/* ပေးငွေ : */}
                  <div className="bg-[#F2F0F7] rounded-2xl px-4 py-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="inpCheckoutPaid" className="font-bold text-sm text-slate-700 shrink-0">
                        ပေးငွေ :
                      </label>
                      <div className="flex items-center justify-end gap-1.5 flex-1 min-w-0">
                        <input
                          ref={checkoutPaidInputRef}
                          id="inpCheckoutPaid"
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          enterKeyHint="done"
                          autoFocus
                          value={paidInput}
                          onChange={(e) => setPaidInput(e.target.value.replace(/[^0-9]/g, ''))}
                          placeholder={isCredit ? '0' : String(grandTotal)}
                          className="w-full max-w-[160px] bg-white px-3 py-2 rounded-xl border border-[#D3C2FE] text-right font-extrabold text-base text-[#3B1F9F] focus:outline-none focus:ring-2 focus:ring-[#3B1F9F] tabular-nums"
                        />
                        <span className="text-xs font-bold text-[#3B1F9F] shrink-0">{currency}</span>
                        {paidInput !== '' && (
                          <button
                            type="button"
                            onClick={() => {
                              setPaidInput('');
                              checkoutPaidInputRef.current?.focus();
                            }}
                            aria-label="Clear Paid"
                            className="w-7 h-7 rounded-full bg-slate-200 hover:bg-slate-300 text-slate-600 text-xs font-bold flex items-center justify-center shrink-0"
                          >
                            ✕
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setPaidInput(String(grandTotal))}
                        className="px-2.5 py-1 rounded-lg bg-white border border-[#D3C2FE] text-[#3B1F9F] text-[11px] font-bold hover:bg-[#F0ECFC]"
                      >
                        အပြည့် ({grandTotal.toLocaleString()})
                      </button>
                      <button
                        type="button"
                        onClick={() => setPaidInput('0')}
                        className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-600 text-[11px] font-bold hover:bg-slate-100"
                      >
                        0 (အကြွေး)
                      </button>
                    </div>
                  </div>

                  {/* ကျန်ငွေ : */}
                  <div className="bg-[#F2F0F7] rounded-2xl px-4 py-3 flex items-center justify-between tabular-nums">
                    <span className="font-bold text-sm text-slate-700">ကျန်ငွေ :</span>
                    <span
                      className={`font-extrabold text-base ${
                        balanceAmount > 0 ? 'text-rose-600' : 'text-slate-700'
                      }`}
                    >
                      {fmtMoney(balanceAmount)}
                    </span>
                  </div>

                  {/* အမ်းငွေ : */}
                  <div className="bg-[#F2F0F7] rounded-2xl px-4 py-3 flex items-center justify-between tabular-nums">
                    <span className="font-bold text-sm text-slate-700">အမ်းငွေ :</span>
                    <span
                      className={`font-extrabold text-base ${
                        changeAmount > 0 ? 'text-emerald-600' : 'text-slate-700'
                      }`}
                    >
                      {fmtMoney(changeAmount)}
                    </span>
                  </div>
                </form>

                <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50 flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setCheckoutModalOpen(false)}
                    className="px-4 py-3 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-700 text-xs sm:text-sm font-bold"
                  >
                    မလုပ်တော့ပါ
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleSaveOrder}
                    className={`flex-1 py-3 rounded-xl ${
                      isEditingCurrentMode
                        ? 'bg-amber-600 hover:bg-amber-700'
                        : 'bg-[#3B1F9F] hover:bg-[#2E1680]'
                    } disabled:opacity-50 text-white text-sm font-bold shadow-sm transition`}
                  >
                    {saving ? 'သိမ်းနေပါသည်...' : `✓ ${checkoutActionLabel}`}
                  </button>
                </div>
              </>
            ) : (
              <div className="p-6 sm:p-7 flex flex-col items-center text-center">
                {/* Centered Animated Checkmark */}
                <div className="relative w-24 h-24 flex items-center justify-center my-2">
                  <span className="absolute inset-0 rounded-full bg-emerald-400/30 animate-pulse-ring" />
                  <div className="w-20 h-20 rounded-full bg-emerald-500 shadow-lg shadow-emerald-500/30 flex items-center justify-center animate-check-pop">
                    <svg
                      viewBox="0 0 36 36"
                      className="w-11 h-11 text-white"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="3.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M8 18.5L15 25.5L28 11" className="animate-check-stroke" />
                    </svg>
                  </div>
                </div>

                <h3 className="font-extrabold text-lg sm:text-xl text-slate-900 mt-3">
                  {isPurchase ? 'အဝယ်စာရင်း သိမ်းပြီးပါပြီ' : 'ငွေရှင်းပြီးပါပြီ'}
                </h3>
                {completedOrder && (
                  <>
                    <div className="font-mono text-xs text-slate-500 mt-1">
                      #{completedOrder.voucher.receiptNo || completedOrder.clientOrderId}
                    </div>
                    <div className="w-full mt-4 rounded-2xl bg-slate-50 border border-slate-200 p-3.5 space-y-1.5 text-xs sm:text-sm tabular-nums">
                      <div className="flex items-center justify-between">
                        <span className="text-slate-500">စုစုပေါင်း</span>
                        <span className="font-extrabold text-slate-900">
                          {fmtMoney(completedOrder.voucher.totalAmount)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-slate-500">ပေးငွေ</span>
                        <span className="font-bold text-[#3B1F9F]">
                          {fmtMoney(completedOrder.voucher.paidAmount ?? completedOrder.voucher.totalAmount)}
                        </span>
                      </div>
                      {(Number(completedOrder.voucher.changeAmount) || 0) > 0 && (
                        <div className="flex items-center justify-between">
                          <span className="text-slate-500">အမ်းငွေ</span>
                          <span className="font-bold text-emerald-600">
                            {fmtMoney(completedOrder.voucher.changeAmount)}
                          </span>
                        </div>
                      )}
                      {(Number(completedOrder.voucher.balanceAmount) || 0) > 0 && (
                        <div className="flex items-center justify-between">
                          <span className="text-slate-500">ကျန်ငွေ</span>
                          <span className="font-bold text-rose-600">
                            {fmtMoney(completedOrder.voucher.balanceAmount)}
                          </span>
                        </div>
                      )}
                    </div>
                  </>
                )}

                {/* Bottom Action Buttons: Print, Send Receipt, Finish */}
                <div className="w-full grid grid-cols-3 gap-2 mt-6">
                  <button
                    type="button"
                    onClick={() => {
                      if (!completedOrder) return;
                      printReceiptSmart(completedOrder, {
                        session,
                        onNotice: (msg, isErr) => onNotice(msg, isErr ? 'error' : 'success'),
                      });
                    }}
                    className="py-3 px-2 rounded-xl bg-[#F0ECFC] hover:bg-[#D3C2FE]/60 text-[#3B1F9F] font-bold text-xs sm:text-sm transition flex items-center justify-center gap-1"
                  >
                    🖨️ Print
                  </button>
                  <button
                    type="button"
                    disabled={sendingReceipt}
                    onClick={handleSendReceipt}
                    className="py-3 px-2 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 font-bold text-xs sm:text-sm transition flex items-center justify-center gap-1 disabled:opacity-50"
                  >
                    📤 {sendingReceipt ? '...' : 'Send Receipt'}
                  </button>
                  <button
                    type="button"
                    onClick={handleFinishCheckout}
                    className="py-3 px-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs sm:text-sm shadow-sm transition flex items-center justify-center gap-1"
                  >
                    ✓ Finish
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Out of Stock / Insufficient Stock Alert Dialog */}
      {stockAlertModal?.open && (
        <div
          className="fixed inset-0 z-[60] bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => setStockAlertModal(null)}
        >
          <div
            className="bg-white w-full max-w-sm rounded-3xl shadow-2xl border border-rose-200 overflow-hidden animate-check-pop"
            onClick={(e) => e.stopPropagation()}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="stockAlertTitle"
          >
            <div className="p-6 text-center space-y-3">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-600">
                <PackageX className="w-7 h-7" />
              </div>
              <h3 id="stockAlertTitle" className="text-lg font-extrabold text-slate-900">
                {stockAlertModal.availableQty <= 0 ? 'ပစ္စည်းကုန်နေပါသည်' : 'Stock မလုံလောက်ပါ'}
              </h3>
              <div className="rounded-2xl bg-rose-50/70 border border-rose-100 px-3.5 py-2.5 text-sm font-bold text-rose-800 break-words">
                {stockAlertModal.productName}
              </div>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                {stockAlertModal.availableQty <= 0
                  ? 'လက်ကျန် Stock 0 ဖြစ်နေသောကြောင့် ရောင်းချခွင့်မရှိပါ။ Stock ထပ်ဖြည့်ပြီးမှသာ ရောင်းချနိုင်ပါမည်။'
                  : `လက်ကျန် Stock (${stockAlertModal.availableQty} ${stockAlertModal.unitName}) သာ ကျန်ရှိသောကြောင့် ထပ်မံထည့်သွင်း၍ မရပါ။`}
              </p>
              <button
                type="button"
                autoFocus
                onClick={() => setStockAlertModal(null)}
                className="w-full py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-bold shadow-sm transition"
              >
                နားလည်ပါပြီ
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
