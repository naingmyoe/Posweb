import { extractOrderItemsSafe, formatDateTimeDisplay, getCurrencySymbol } from './format';
import type {
  OrderRecord,
  ReceiptFontDesign,
  ReceiptLineStyle,
  ReceiptSettings,
  ThermalPrinterState,
  UserSession,
} from '../types';

const KNOWN_BT_PRINTER_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '6e400001-b5a3-f393-e0a9-e50e24dcca9e',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  '0000ae30-0000-1000-8000-00805f9b34fb',
  'bef8d6c9-9c21-4c9e-b632-bd58c1009f9f',
];

interface BtCharacteristicLike {
  properties?: { writeWithoutResponse?: boolean; write?: boolean };
  writeValueWithoutResponse?: (data: BufferSource) => Promise<void>;
  writeValueWithResponse?: (data: BufferSource) => Promise<void>;
  writeValue?: (data: BufferSource) => Promise<void>;
}

interface BtDeviceLike {
  id?: string;
  name?: string;
  gatt?: {
    connected: boolean;
    connect: () => Promise<{
      disconnect: () => void;
      getPrimaryServices: () => Promise<Array<{ getCharacteristics: () => Promise<BtCharacteristicLike[]> }>>;
    }>;
    disconnect: () => void;
  };
  addEventListener: (ev: string, cb: () => void) => void;
}

const btConnection: {
  device: BtDeviceLike | null;
  characteristic: BtCharacteristicLike | null;
  state: ThermalPrinterState;
  listeners: Set<(st: ThermalPrinterState) => void>;
} = {
  device: null,
  characteristic: null,
  state: {
    connected: false,
    connecting: false,
    printing: false,
    deviceName: typeof localStorage !== 'undefined' ? localStorage.getItem('unpos_bt_printer_name') || '' : '',
    deviceId: typeof localStorage !== 'undefined' ? localStorage.getItem('unpos_bt_printer_id') || '' : '',
    lastError: '',
  },
  listeners: new Set(),
};

function emitBtState() {
  const snapshot = { ...btConnection.state };
  btConnection.listeners.forEach((cb) => cb(snapshot));
}

export function getThermalPrinterState(): ThermalPrinterState {
  return { ...btConnection.state };
}

export function subscribeThermalPrinterState(cb: (st: ThermalPrinterState) => void): () => void {
  btConnection.listeners.add(cb);
  return () => btConnection.listeners.delete(cb);
}

export function isWebBluetoothSupported(): boolean {
  return typeof navigator !== 'undefined' && Boolean((navigator as unknown as { bluetooth?: unknown }).bluetooth);
}

export const RECEIPT_FONT_DESIGNS: Array<{ key: ReceiptFontDesign; label: string; css: string }> = [
  { key: 'default', label: 'Default', css: "'Plus Jakarta Sans', 'Padauk', 'Myanmar Text', sans-serif" },
  { key: 'noto_sans_mm', label: 'Noto Sans Myanmar', css: "'Noto Sans Myanmar', 'Plus Jakarta Sans', sans-serif" },
  { key: 'noto_serif_mm', label: 'Noto Serif Myanmar', css: "'Noto Serif Myanmar', Georgia, serif" },
  { key: 'padauk', label: 'Padauk Myanmar', css: "'Padauk', 'Plus Jakarta Sans', sans-serif" },
  { key: 'serif', label: 'Classic Serif', css: "'Playfair Display', Georgia, 'Noto Serif Myanmar', serif" },
  { key: 'mono', label: 'Receipt Mono', css: "'JetBrains Mono', ui-monospace, 'Courier New', 'Padauk', monospace" },
  { key: 'rounded', label: 'Soft Rounded', css: "'Nunito', 'Trebuchet MS', 'Padauk', sans-serif" },
];

export function getReceiptFontCss(design?: ReceiptFontDesign): string {
  const k = design === 'sans' ? 'default' : design;
  return RECEIPT_FONT_DESIGNS.find((d) => d.key === k)?.css || RECEIPT_FONT_DESIGNS[0].css;
}

export function getReceiptFontLabel(design?: ReceiptFontDesign): string {
  const k = design === 'sans' ? 'default' : design;
  return RECEIPT_FONT_DESIGNS.find((d) => d.key === k)?.label || 'Default';
}

const normalizeFontDesign = (val: unknown): ReceiptFontDesign => {
  if (
    val === 'default' ||
    val === 'sans' ||
    val === 'noto_sans_mm' ||
    val === 'noto_serif_mm' ||
    val === 'padauk' ||
    val === 'serif' ||
    val === 'mono' ||
    val === 'rounded'
  ) {
    return val === 'sans' ? 'default' : val;
  }
  return 'default';
};

const normalizeAlign = (val: unknown, fallback: 'left' | 'center' | 'right' = 'center'): 'left' | 'center' | 'right' =>
  val === 'left' || val === 'center' || val === 'right' ? val : fallback;

function normalizeLineStyles(
  rawStyles: unknown,
  fallbackLines: string[],
  defaults: {
    fontDesign: ReceiptFontDesign;
    firstFontSize: number;
    restFontSize: number;
    firstBold: boolean;
    restBold: boolean;
    italic: boolean;
    underline: boolean;
    align: 'left' | 'center' | 'right';
    minSize: number;
    maxSize: number;
  }
): ReceiptLineStyle[] {
  if (Array.isArray(rawStyles) && rawStyles.length > 0) {
    return rawStyles.map((item, idx) => {
      const rec = (item && typeof item === 'object' ? item : {}) as Partial<ReceiptLineStyle>;
      const rawSize = Number(rec.fontSize);
      const fallbackSz = idx === 0 ? defaults.firstFontSize : defaults.restFontSize;
      return {
        text: typeof rec.text === 'string' ? rec.text : String(fallbackLines[idx] ?? ''),
        fontDesign: normalizeFontDesign(rec.fontDesign ?? defaults.fontDesign),
        fontSize: Math.min(defaults.maxSize, Math.max(defaults.minSize, Number.isFinite(rawSize) && rawSize > 0 ? rawSize : fallbackSz)),
        bold: typeof rec.bold === 'boolean' ? rec.bold : idx === 0 ? defaults.firstBold : defaults.restBold,
        italic: typeof rec.italic === 'boolean' ? rec.italic : defaults.italic,
        underline: typeof rec.underline === 'boolean' ? rec.underline : defaults.underline,
        align: normalizeAlign(rec.align, defaults.align),
      };
    });
  }
  return fallbackLines.map((line, idx) => ({
    text: line,
    fontDesign: defaults.fontDesign,
    fontSize: Math.min(defaults.maxSize, Math.max(defaults.minSize, idx === 0 ? defaults.firstFontSize : defaults.restFontSize)),
    bold: idx === 0 ? defaults.firstBold : defaults.restBold,
    italic: defaults.italic,
    underline: defaults.underline,
    align: defaults.align,
  }));
}

export function getReceiptSettings(session?: Partial<UserSession> | null): ReceiptSettings {
  let saved: Record<string, unknown> = {};
  try {
    saved = JSON.parse(localStorage.getItem('unpos_receipt_settings') || '{}') || {};
  } catch {
    saved = {};
  }

  const defaultHeaders = [
    session?.businessName || 'UN Mobile Pos',
    session?.address || '',
    session?.phoneNo ? `Tel: ${session.phoneNo}` : '',
  ].filter((x) => String(x || '').trim().length > 0);

  let headerLines = Array.isArray(saved.headerLines) ? saved.headerLines.map((x) => String(x || '')) : null;
  if (!headerLines) {
    const legacy = [saved.headerLine1, saved.headerLine2, saved.headerLine3].filter((x) => String(x || '').trim().length > 0);
    headerLines = legacy.length > 0 ? legacy.map(String) : defaultHeaders.length > 0 ? defaultHeaders : ['UN Mobile Pos'];
  }

  let footerLines = Array.isArray(saved.footerLines) ? saved.footerLines.map((x) => String(x || '')) : null;
  if (!footerLines) {
    const legacyFooter = String(saved.footerLine || 'ဝယ်ယူအားပေးမှုကို ကျေးဇူးတင်ပါသည်')
      .split('\n')
      .map((x) => x.trim())
      .filter(Boolean);
    footerLines = legacyFooter.length > 0 ? legacyFooter : ['ဝယ်ယူအားပေးမှုကို ကျေးဇူးတင်ပါသည်'];
  }

  const cleanHeaders = headerLines.map((x) => String(x || '').trim()).filter(Boolean);
  const effectiveHeaders = cleanHeaders.length > 0 ? cleanHeaders : ['UN Mobile Pos'];
  const cleanFooters = footerLines.map((x) => String(x || '').trim()).filter(Boolean);

  const headerAlign = normalizeAlign(saved.headerAlign, 'center');
  const headerBold = saved.headerBold !== false;
  const headerItalic = Boolean(saved.headerItalic);
  const headerUnderline = Boolean(saved.headerUnderline);
  const headerFontDesign = normalizeFontDesign(saved.headerFontDesign);
  const headerFontSize = Math.min(44, Math.max(12, Number(saved.headerFontSize) || 24));

  const footerAlign = normalizeAlign(saved.footerAlign, 'center');
  const footerBold = Boolean(saved.footerBold);
  const footerItalic = Boolean(saved.footerItalic);
  const footerUnderline = Boolean(saved.footerUnderline);
  const footerFontDesign = normalizeFontDesign(saved.footerFontDesign);
  const footerFontSize = Math.min(32, Math.max(10, Number(saved.footerFontSize) || 14));

  const headerLineStyles = normalizeLineStyles(saved.headerLineStyles, effectiveHeaders, {
    fontDesign: headerFontDesign,
    firstFontSize: headerFontSize,
    restFontSize: Math.max(12, Math.round(headerFontSize * 0.68)),
    firstBold: true,
    restBold: headerBold,
    italic: headerItalic,
    underline: headerUnderline,
    align: headerAlign,
    minSize: 10,
    maxSize: 48,
  });

  const footerLineStyles = normalizeLineStyles(saved.footerLineStyles, cleanFooters, {
    fontDesign: footerFontDesign,
    firstFontSize: footerFontSize,
    restFontSize: footerFontSize,
    firstBold: footerBold,
    restBold: footerBold,
    italic: footerItalic,
    underline: footerUnderline,
    align: footerAlign,
    minSize: 10,
    maxSize: 36,
  });

  const readLabel = (key: string, fallback: string) =>
    typeof saved[key] === 'string' ? String(saved[key]) : fallback;

  return {
    paperWidth: saved.paperWidth === '58mm' ? '58mm' : '80mm',
    template: saved.template === 'template1' ? 'template1' : 'template2',
    headerLines: headerLineStyles.map((l) => l.text).filter((t) => t.trim().length > 0),
    headerLineStyles,
    headerAlign,
    headerBold,
    headerItalic,
    headerUnderline,
    headerFontDesign,
    headerFontSize,
    headerLogo:
      saved.headerLogo === 'store' || saved.headerLogo === 'food' || saved.headerLogo === 'coffee' || saved.headerLogo === 'custom'
        ? saved.headerLogo
        : '',
    headerLogoDataUrl: String(saved.headerLogoDataUrl || ''),
    footerLines: footerLineStyles.map((l) => l.text).filter((t) => t.trim().length > 0),
    footerLineStyles,
    footerAlign,
    footerBold,
    footerItalic,
    footerUnderline,
    footerFontDesign,
    footerFontSize,
    showDiscount: saved.showDiscount !== false,
    showFee: saved.showFee !== false,
    showReceiptNo: saved.showReceiptNo !== false,
    autoCut: saved.autoCut !== false,
    bottomFeedLines: Math.min(10, Math.max(1, Number(saved.bottomFeedLines) || 3)),
    printDensityPercent: (() => {
      const pct = Number(saved.printDensityPercent);
      if (Number.isFinite(pct) && pct >= 10 && pct <= 100) return Math.round(pct);
      const dark = Number(saved.printDarkness);
      if (Number.isFinite(dark) && dark >= 75 && dark <= 210) {
        return Math.min(100, Math.max(10, Math.round(((dark - 75) / 130) * 100)));
      }
      return 50;
    })(),
    printDarkness: (() => {
      const pct = Number(saved.printDensityPercent);
      if (Number.isFinite(pct) && pct >= 10 && pct <= 100) {
        return Math.round(75 + (pct / 100) * 130);
      }
      return Math.min(205, Math.max(80, Number(saved.printDarkness) || 140));
    })(),
    bodyFontSize: Math.min(32, Math.max(12, Number(saved.bodyFontSize) || 18)),
    paperSpacing: Math.min(32, Math.max(4, Number(saved.paperSpacing) || 12)),
    lineSpacing: Math.min(2.0, Math.max(1.0, Number(saved.lineSpacing) || 1.3)),
    printerMode:
      saved.printerMode === 'text' || saved.printerMode === 'browser' ? saved.printerMode : 'image',
    printSpeed:
      saved.printSpeed === 'balanced' || saved.printSpeed === 'compatible' ? saved.printSpeed : 'fast',
    itemLabel: readLabel('itemLabel', 'အမည်'),
    qtyLabel: readLabel('qtyLabel', 'ဦးရေ'),
    priceLabel: readLabel('priceLabel', 'ဈေး'),
    amountLabel: readLabel('amountLabel', 'သင့်ငွေ'),
    subtotalLabel: readLabel('subtotalLabel', 'Subtotal'),
    discountLabel: readLabel('discountLabel', 'Discount'),
    feeLabel: readLabel('feeLabel', 'Fee'),
    totalLabel: readLabel('totalLabel', 'TOTAL'),
    paidLabel: readLabel('paidLabel', 'Paid'),
    changeLabel: readLabel('changeLabel', 'Change'),
    balanceLabel: readLabel('balanceLabel', 'ကျန်ငွေ'),
  };
}

export function saveReceiptSettings(partialOrFull: Partial<ReceiptSettings>, session?: Partial<UserSession> | null): ReceiptSettings {
  const current = getReceiptSettings(session);
  const next: ReceiptSettings = { ...current, ...partialOrFull };

  if (typeof partialOrFull.printDensityPercent === 'number') {
    const pct = Math.min(100, Math.max(10, Math.round(partialOrFull.printDensityPercent)));
    next.printDensityPercent = pct;
    next.printDarkness = Math.round(75 + (pct / 100) * 130);
  } else if (typeof partialOrFull.printDarkness === 'number') {
    const dark = Math.min(205, Math.max(80, Math.round(partialOrFull.printDarkness)));
    next.printDarkness = dark;
    next.printDensityPercent = Math.min(100, Math.max(10, Math.round(((dark - 75) / 130) * 100)));
  }

  if (Array.isArray(partialOrFull.headerLineStyles)) {
    next.headerLineStyles = partialOrFull.headerLineStyles;
    const clean = partialOrFull.headerLineStyles.map((l) => String(l.text || '').trim()).filter(Boolean);
    next.headerLines = clean.length > 0 ? clean : ['UN Mobile Pos'];
  } else if (Array.isArray(next.headerLines)) {
    const clean = next.headerLines.map((x) => String(x || '').trim()).filter(Boolean);
    next.headerLines = clean.length > 0 ? clean : ['UN Mobile Pos'];
  }

  if (Array.isArray(partialOrFull.footerLineStyles)) {
    next.footerLineStyles = partialOrFull.footerLineStyles;
    next.footerLines = partialOrFull.footerLineStyles.map((l) => String(l.text || '').trim()).filter(Boolean);
  } else if (Array.isArray(next.footerLines)) {
    next.footerLines = next.footerLines.map((x) => String(x || '').trim()).filter(Boolean);
  }

  localStorage.setItem('unpos_receipt_settings', JSON.stringify(next));
  return next;
}

export function getPrintableHeaderLines(cfg: ReceiptSettings): ReceiptLineStyle[] {
  const list = (cfg.headerLineStyles || []).filter((l) => String(l.text || '').trim().length > 0);
  if (list.length > 0) return list;
  return (cfg.headerLines || ['UN Mobile Pos']).map((text, idx) => ({
    text,
    fontDesign: cfg.headerFontDesign,
    fontSize: idx === 0 ? cfg.headerFontSize : Math.max(12, Math.round(cfg.headerFontSize * 0.68)),
    bold: idx === 0 || cfg.headerBold,
    italic: cfg.headerItalic,
    underline: cfg.headerUnderline,
    align: cfg.headerAlign,
  }));
}

export function getPrintableFooterLines(cfg: ReceiptSettings): ReceiptLineStyle[] {
  const list = (cfg.footerLineStyles || []).filter((l) => String(l.text || '').trim().length > 0);
  if (list.length > 0) return list;
  return (cfg.footerLines || []).map((text) => ({
    text,
    fontDesign: cfg.footerFontDesign,
    fontSize: cfg.footerFontSize,
    bold: cfg.footerBold,
    italic: cfg.footerItalic,
    underline: cfg.footerUnderline,
    align: cfg.footerAlign,
  }));
}

export function buildSampleReceiptOrder(session?: Partial<UserSession> | null): OrderRecord {
  return {
    clientOrderId: 'UN-240501-001',
    syncStatus: 'synced',
    createdAt: Date.now(),
    voucher: {
      receiptNo: 'UN-240501-001',
      timestamp: Date.now(),
      customerName: 'U Kyaw Min',
      cashierName: session?.username || 'Admin',
      paymentMethod: 'CASH',
      totalAmount: 15000,
      totalItems: 5,
      isCompleted: true,
      isPurchase: false,
      isDeleted: false,
      paidAmount: 15500,
      changeAmount: 500,
      balanceAmount: 0,
      discount: 500,
      fee: 500,
      note: 'ကျေးဇူးတင်ပါသည်',
    },
    items: [
      { productId: 1, productName: 'Premier Coffee 3in1', quantity: 2, purchasePrice: 4000, sellingPrice: 4500, unitName: 'Pack', conversionFactor: 1, lineTotal: 9000 },
      { productId: 2, productName: 'Royal D Drink', quantity: 3, purchasePrice: 1500, sellingPrice: 2000, unitName: 'Bottle', conversionFactor: 1, lineTotal: 6000 },
    ],
  };
}

export function normalizeReceiptPrintData(order: OrderRecord, cfg: ReceiptSettings) {
  const v = order.voucher;
  const isPurchase = Boolean(v.isPurchase);
  const items = extractOrderItemsSafe(order);
  const rNo = v.receiptNo || order.clientOrderId || '-';
  const ts = Number(v.timestamp || order.createdAt || Date.now());
  const discount = Number(v.discount) || 0;
  const fee = Number(v.fee) || 0;
  const grandTotal = Number(v.totalAmount) || 0;
  const subTotal = Math.max(0, grandTotal + discount - fee);
  const paidAmt = Number(v.paidAmount ?? grandTotal) || 0;
  const changeAmt = Number(v.changeAmount) || 0;
  const balanceAmt = Number(v.balanceAmount) || 0;
  const currency = getCurrencySymbol();

  const normalizedItems = items.map((it) => {
    const qty = Number(it.quantity) || 1;
    const price = isPurchase ? Number(it.purchasePrice || it.sellingPrice) || 0 : Number(it.sellingPrice) || 0;
    const total = Number(it.lineTotal) || qty * price;
    return {
      name: String(it.productName || '-'),
      unit: String(it.unitName || ''),
      qty,
      price,
      total,
    };
  });

  return { v, isPurchase, rNo, ts, discount, fee, grandTotal, subTotal, paidAmt, changeAmt, balanceAmt, currency, items: normalizedItems, cfg };
}

function wrapCanvasTextLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const raw = String(text || '').trim();
  if (!raw) return [''];
  const words = raw.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    const candidate = current ? `${current} ${w}` : w;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      if (ctx.measureText(w).width <= maxWidth) {
        current = w;
      } else {
        let part = '';
        for (const ch of Array.from(w)) {
          if (ctx.measureText(part + ch).width > maxWidth && part) {
            lines.push(part);
            part = ch;
          } else {
            part += ch;
          }
        }
        current = part;
      }
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [''];
}

export function renderReceiptToThermalCanvas(order: OrderRecord, cfg: ReceiptSettings): HTMLCanvasElement {
  const d = normalizeReceiptPrintData(order, cfg);
  const is58 = cfg.paperWidth === '58mm';
  const width = is58 ? 384 : 576;
  const basePad = Math.min(32, Math.max(4, Number(cfg.paperSpacing) || 12));
  const pad = is58 ? Math.max(4, Math.round(basePad * 0.85)) : Math.max(6, Math.round(basePad * 1.15));
  const contentW = width - pad * 2;
  const fontStack = `'Plus Jakarta Sans', 'Padauk', 'Myanmar Text', sans-serif`;
  const bodyScale = (Number(cfg.bodyFontSize) || 18) / 18;
  const lineMul = Math.min(2.0, Math.max(1.0, Number(cfg.lineSpacing) || 1.3));

  const measureCanvas = document.createElement('canvas');
  measureCanvas.width = width;
  measureCanvas.height = 100;
  const mctx = measureCanvas.getContext('2d')!;

  type Cmd =
    | { type: 'text'; text: string; xAlign: 'left' | 'center' | 'right'; y: number; font: string; underline?: boolean }
    | { type: 'lr'; left: string; right: string; y: number; font: string }
    | { type: 'colsHeader'; y: number; font: string }
    | { type: 'colsRow'; nameLines: string[]; qtyTxt: string; priceTxt: string; totTxt: string; y: number; lineH: number; font: string }
    | { type: 'dash'; y: number }
    | { type: 'solid'; y: number };

  const commands: Cmd[] = [];
  let y = Math.max(10, pad);

  const headerStyledLines = getPrintableHeaderLines(cfg);
  headerStyledLines.forEach((line) => {
    const px = is58 ? Math.round(line.fontSize * 1.05) : Math.round(line.fontSize * 1.3);
    const fontCss = getReceiptFontCss(line.fontDesign);
    mctx.font = `${line.italic ? 'italic ' : ''}${line.bold ? '700' : '400'} ${px}px ${fontCss}`;
    wrapCanvasTextLines(mctx, line.text, contentW).forEach((wl) => {
      commands.push({
        type: 'text',
        text: wl,
        xAlign: line.align,
        y: y + px,
        font: mctx.font,
        underline: Boolean(line.underline),
      });
      y += Math.round(px * lineMul);
    });
    y += 4;
  });

  y += 4;
  commands.push({ type: 'dash', y });
  y += 12;

  const metaPx = Math.round((is58 ? 17 : 21) * bodyScale);
  mctx.font = `500 ${metaPx}px ${fontStack}`;
  const metaLines = [
    `Date: ${formatDateTimeDisplay(d.ts)}`,
    `${d.isPurchase ? 'Supplier' : 'Customer'}: ${d.v.customerName || 'Not Register'}`,
    `Cashier: ${d.v.cashierName || '-'}`,
  ].filter(Boolean);
  metaLines.forEach((ml) => {
    wrapCanvasTextLines(mctx, ml, contentW).forEach((wl) => {
      commands.push({ type: 'text', text: wl, xAlign: 'left', y: y + metaPx, font: mctx.font });
      y += Math.round(metaPx * lineMul);
    });
  });

  y += 6;
  commands.push({ type: 'dash', y });
  y += 12;

  const itemPx = Math.round((is58 ? 18 : 22) * bodyScale);
  const subPx = Math.round((is58 ? 16 : 20) * bodyScale);

  const lbl = (val: string | undefined, fallback: string) => (val && val.trim() ? val.trim() : fallback);
  const itemLbl = lbl(cfg.itemLabel, 'အမည်');
  const qtyLbl = lbl(cfg.qtyLabel, 'ဦးရေ');
  const priceLbl = lbl(cfg.priceLabel, 'ဈေး');
  const amountLbl = lbl(cfg.amountLabel, 'သင့်ငွေ');
  const subtotalLbl = lbl(cfg.subtotalLabel, 'Subtotal');
  const discountLbl = lbl(cfg.discountLabel, 'Discount');
  const feeLbl = lbl(cfg.feeLabel, 'Fee');
  const totalLbl = lbl(cfg.totalLabel, 'TOTAL');
  const paidLbl = lbl(cfg.paidLabel, 'Paid');
  const changeLbl = lbl(cfg.changeLabel, 'Change');
  const balanceLbl = lbl(cfg.balanceLabel, 'ကျန်ငွေ');

  if (cfg.template === 'template2') {
    mctx.font = `700 ${subPx}px ${fontStack}`;
    commands.push({ type: 'colsHeader', y: y + subPx, font: mctx.font });
    y += Math.round(subPx * (lineMul + 0.08)) + 4;
    commands.push({ type: 'dash', y });
    y += 10;

    d.items.forEach((it) => {
      mctx.font = `600 ${itemPx}px ${fontStack}`;
      const col1W = Math.round(contentW * 0.44);
      const wrapped = wrapCanvasTextLines(mctx, it.name, col1W);
      const qtyTxt = `${it.qty}${it.unit ? ` ${it.unit}` : ''}`;
      const rowLineH = Math.round(itemPx * lineMul);
      commands.push({
        type: 'colsRow',
        nameLines: wrapped,
        qtyTxt,
        priceTxt: it.price.toLocaleString(),
        totTxt: it.total.toLocaleString(),
        y: y + itemPx,
        lineH: rowLineH,
        font: mctx.font,
      });
      y += wrapped.length * rowLineH + Math.round(6 * lineMul);
    });
  } else {
    d.items.forEach((it, idx) => {
      mctx.font = `700 ${itemPx}px ${fontStack}`;
      wrapCanvasTextLines(mctx, `${idx + 1}. ${it.name}`, contentW).forEach((wl) => {
        commands.push({ type: 'text', text: wl, xAlign: 'left', y: y + itemPx, font: mctx.font });
        y += Math.round(itemPx * lineMul);
      });
      mctx.font = `500 ${subPx}px ${fontStack}`;
      commands.push({
        type: 'lr',
        left: `  ${it.price.toLocaleString()} x ${it.qty} ${it.unit}`.trim(),
        right: it.total.toLocaleString(),
        y: y + subPx,
        font: mctx.font,
      });
      y += Math.round(subPx * lineMul) + Math.round(5 * lineMul);
    });
  }

  y += 4;
  commands.push({ type: 'dash', y });
  y += 12;

  const totPx = Math.round((is58 ? 20 : 24) * bodyScale);
  const bigTotPx = Math.round((is58 ? 24 : 30) * bodyScale);
  mctx.font = `500 ${totPx}px ${fontStack}`;
  if (cfg.showDiscount || cfg.showFee) {
    const hasAdj = (d.discount > 0 && cfg.showDiscount) || (d.fee > 0 && cfg.showFee);
    if (hasAdj) {
      mctx.font = `800 ${bigTotPx}px ${fontStack}`;
      commands.push({ type: 'lr', left: `${subtotalLbl}:`, right: `${d.subTotal.toLocaleString()} ${d.currency}`, y: y + bigTotPx, font: mctx.font });
      y += Math.round(bigTotPx * lineMul);

      mctx.font = `500 ${totPx}px ${fontStack}`;
      if (d.discount > 0 && cfg.showDiscount) {
        commands.push({ type: 'lr', left: `${discountLbl}:`, right: `-${d.discount.toLocaleString()} ${d.currency}`, y: y + totPx, font: mctx.font });
        y += Math.round(totPx * lineMul);
      }
      if (d.fee > 0 && cfg.showFee) {
        commands.push({ type: 'lr', left: `${feeLbl}:`, right: `+${d.fee.toLocaleString()} ${d.currency}`, y: y + totPx, font: mctx.font });
        y += Math.round(totPx * lineMul);
      }
    } else {
      mctx.font = `800 ${bigTotPx}px ${fontStack}`;
      commands.push({ type: 'lr', left: `${totalLbl}:`, right: `${d.grandTotal.toLocaleString()} ${d.currency}`, y: y + bigTotPx, font: mctx.font });
      y += Math.round(bigTotPx * (lineMul + 0.05));
    }

    mctx.font = `600 ${totPx}px ${fontStack}`;
    commands.push({ type: 'lr', left: `${paidLbl}:`, right: `${d.paidAmt.toLocaleString()} ${d.currency}`, y: y + totPx, font: mctx.font });
    y += Math.round(totPx * lineMul);
    if (d.changeAmt > 0) {
      commands.push({ type: 'lr', left: `${changeLbl}:`, right: `${d.changeAmt.toLocaleString()} ${d.currency}`, y: y + totPx, font: mctx.font });
      y += Math.round(totPx * lineMul);
    }
    if (d.balanceAmt > 0) {
      mctx.font = `700 ${totPx}px ${fontStack}`;
      commands.push({ type: 'lr', left: `${balanceLbl}:`, right: `${d.balanceAmt.toLocaleString()} ${d.currency}`, y: y + totPx, font: mctx.font });
      y += Math.round(totPx * lineMul);
    }
  } else {
    mctx.font = `800 ${bigTotPx}px ${fontStack}`;
    commands.push({ type: 'lr', left: `${totalLbl}:`, right: `${d.grandTotal.toLocaleString()} ${d.currency}`, y: y + bigTotPx, font: mctx.font });
    y += Math.round(bigTotPx * (lineMul + 0.05));
  }

  y += 6;
  commands.push({ type: 'dash', y });
  y += 12;
  mctx.font = `500 ${subPx}px ${fontStack}`;
  commands.push({
    type: 'lr',
    left: cfg.showReceiptNo ? `No: ${d.rNo}` : '',
    right: d.v.paymentMethod || 'CASH',
    y: y + subPx,
    font: mctx.font,
  });
  y += Math.round(subPx * lineMul);
  if (d.v.note) {
    wrapCanvasTextLines(mctx, `Note: ${d.v.note}`, contentW).forEach((wl) => {
      commands.push({ type: 'text', text: wl, xAlign: 'left', y: y + subPx, font: mctx.font });
      y += Math.round(subPx * lineMul);
    });
  }

  const footerStyledLines = getPrintableFooterLines(cfg);
  if (footerStyledLines.length > 0) {
    y += 8;
    commands.push({ type: 'dash', y });
    y += 14;
    footerStyledLines.forEach((fl) => {
      const footPx = is58 ? Math.round(fl.fontSize * 1.15) : Math.round(fl.fontSize * 1.4);
      const fontCss = getReceiptFontCss(fl.fontDesign);
      mctx.font = `${fl.italic ? 'italic ' : ''}${fl.bold ? '700' : '500'} ${footPx}px ${fontCss}`;
      wrapCanvasTextLines(mctx, fl.text, contentW).forEach((wl) => {
        commands.push({
          type: 'text',
          text: wl,
          xAlign: fl.align,
          y: y + footPx,
          font: mctx.font,
          underline: Boolean(fl.underline),
        });
        y += Math.round(footPx * 1.35);
      });
    });
  }

  y += 6;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = Math.max(80, y);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#000000';
  ctx.strokeStyle = '#000000';
  ctx.textBaseline = 'alphabetic';

  for (const cmd of commands) {
    if (cmd.type === 'text') {
      ctx.font = cmd.font;
      let anchorX = pad;
      if (cmd.xAlign === 'center') {
        ctx.textAlign = 'center';
        anchorX = width / 2;
      } else if (cmd.xAlign === 'right') {
        ctx.textAlign = 'right';
        anchorX = width - pad;
      } else {
        ctx.textAlign = 'left';
      }
      ctx.fillText(cmd.text, anchorX, cmd.y);
      if (cmd.underline) {
        const tw = ctx.measureText(cmd.text).width;
        const lineX1 =
          cmd.xAlign === 'center' ? anchorX - tw / 2 : cmd.xAlign === 'right' ? anchorX - tw : anchorX;
        ctx.save();
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(lineX1, cmd.y + 3);
        ctx.lineTo(lineX1 + tw, cmd.y + 3);
        ctx.stroke();
        ctx.restore();
      }
    } else if (cmd.type === 'lr') {
      ctx.font = cmd.font;
      ctx.textAlign = 'left';
      ctx.fillText(cmd.left, pad, cmd.y);
      ctx.textAlign = 'right';
      ctx.fillText(cmd.right, width - pad, cmd.y);
    } else if (cmd.type === 'colsHeader') {
      ctx.font = cmd.font;
      ctx.textAlign = 'left';
      ctx.fillText(itemLbl, pad, cmd.y);
      ctx.textAlign = 'center';
      ctx.fillText(qtyLbl, pad + contentW * 0.52, cmd.y);
      ctx.textAlign = 'right';
      ctx.fillText(priceLbl, pad + contentW * 0.76, cmd.y);
      ctx.fillText(amountLbl, width - pad, cmd.y);
    } else if (cmd.type === 'colsRow') {
      ctx.font = cmd.font;
      ctx.textAlign = 'left';
      cmd.nameLines.forEach((nl, i) => ctx.fillText(nl, pad, cmd.y + i * cmd.lineH));
      ctx.textAlign = 'center';
      ctx.fillText(cmd.qtyTxt, pad + contentW * 0.52, cmd.y);
      ctx.textAlign = 'right';
      ctx.fillText(cmd.priceTxt, pad + contentW * 0.76, cmd.y);
      ctx.fillText(cmd.totTxt, width - pad, cmd.y);
    } else if (cmd.type === 'dash') {
      ctx.save();
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.moveTo(pad, cmd.y);
      ctx.lineTo(width - pad, cmd.y);
      ctx.stroke();
      ctx.restore();
    } else if (cmd.type === 'solid') {
      ctx.save();
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(pad, cmd.y);
      ctx.lineTo(width - pad, cmd.y);
      ctx.stroke();
      ctx.restore();
    }
  }

  return canvas;
}

export function convertThermalCanvasToEscPos(canvas: HTMLCanvasElement, cfg: ReceiptSettings): Uint8Array {
  const width = canvas.width;
  const fullHeight = canvas.height;
  const ctx = canvas.getContext('2d')!;
  const imgData = ctx.getImageData(0, 0, width, fullHeight).data;
  const bytesPerRow = Math.ceil(width / 8);
  const threshold = Number(cfg.printDarkness) || 128;

  // Trim trailing all-white rows so BLE does not waste time sending empty pixels
  let effectiveHeight = fullHeight;
  outer: for (let py = fullHeight - 1; py >= 16; py--) {
    const rowStart = py * width * 4;
    for (let px = 0; px < width; px++) {
      const idx = rowStart + px * 4;
      const lum = 0.299 * imgData[idx] + 0.587 * imgData[idx + 1] + 0.114 * imgData[idx + 2];
      if (lum < threshold) {
        effectiveHeight = py + 2;
        break outer;
      }
    }
  }
  effectiveHeight = Math.min(fullHeight, Math.max(24, effectiveHeight));

  const chunks: Uint8Array[] = [new Uint8Array([0x1b, 0x40])];
  const bandHeight = 128;
  const xL = bytesPerRow & 0xff;
  const xH = (bytesPerRow >> 8) & 0xff;

  for (let startY = 0; startY < effectiveHeight; startY += bandHeight) {
    const sliceH = Math.min(bandHeight, effectiveHeight - startY);
    const yL = sliceH & 0xff;
    const yH = (sliceH >> 8) & 0xff;
    const header = new Uint8Array([0x1d, 0x76, 0x30, 0x00, xL, xH, yL, yH]);
    const bandData = new Uint8Array(bytesPerRow * sliceH);

    for (let row = 0; row < sliceH; row++) {
      const py = startY + row;
      const rowOffset = py * width * 4;
      for (let bx = 0; bx < bytesPerRow; bx++) {
        let b = 0;
        const basePx = bx * 8;
        for (let bit = 0; bit < 8; bit++) {
          const px = basePx + bit;
          if (px < width) {
            const idx = rowOffset + px * 4;
            const lum = 0.299 * imgData[idx] + 0.587 * imgData[idx + 1] + 0.114 * imgData[idx + 2];
            if (lum < threshold) b |= 1 << (7 - bit);
          }
        }
        bandData[row * bytesPerRow + bx] = b;
      }
    }
    chunks.push(header, bandData);
  }

  const feedLines = Math.min(10, Math.max(1, Number(cfg.bottomFeedLines) || 3));
  chunks.push(new Uint8Array([0x1b, 0x64, feedLines]));

  if (cfg.autoCut) {
    chunks.push(new Uint8Array([0x1d, 0x56, 0x42, 0x00]));
  }

  const totalLen = chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

export function buildEscPosTextBytes(order: OrderRecord, cfg: ReceiptSettings): Uint8Array {
  const d = normalizeReceiptPrintData(order, cfg);
  const cols = cfg.paperWidth === '58mm' ? 32 : 48;
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [new Uint8Array([0x1b, 0x40])];

  const pushBytes = (...arr: number[]) => chunks.push(new Uint8Array(arr));
  const pushText = (txt: string) => chunks.push(enc.encode(txt));
  const pushLine = (txt = '') => pushText(`${txt}\n`);
  const dash = () => pushLine('-'.repeat(cols));
  const alignCode = (a: 'left' | 'center' | 'right') => (a === 'center' ? 1 : a === 'right' ? 2 : 0);
  const padLR = (left: string, right: string) => {
    const l = String(left || '');
    const r = String(right || '');
    const spaces = Math.max(1, cols - l.length - r.length);
    return `${l}${' '.repeat(spaces)}${r}`;
  };
  const lbl = (val: string | undefined, fallback: string) => (val && val.trim() ? val.trim() : fallback);

  // Header
  getPrintableHeaderLines(cfg).forEach((line, idx) => {
    pushBytes(0x1b, 0x61, alignCode(line.align));
    pushBytes(0x1b, 0x2d, line.underline ? 1 : 0);
    pushBytes(0x1b, 0x45, line.bold ? 1 : 0);
    pushBytes(0x1d, 0x21, line.fontSize >= 26 || idx === 0 ? 0x11 : 0x00);
    pushLine(line.text);
  });
  pushBytes(0x1b, 0x2d, 0, 0x1d, 0x21, 0x00, 0x1b, 0x45, 0, 0x1b, 0x61, 0);
  dash();

  pushLine(`Date: ${formatDateTimeDisplay(d.ts)}`);
  pushLine(`${d.isPurchase ? 'Supplier' : 'Customer'}: ${d.v.customerName || 'Not Register'}`);
  pushLine(`Cashier: ${d.v.cashierName || '-'}`);
  dash();

  // Items
  const itemLbl = lbl(cfg.itemLabel, 'Item');
  const qtyLbl = lbl(cfg.qtyLabel, 'Qty');
  const priceLbl = lbl(cfg.priceLabel, 'Price');
  const amtLbl = lbl(cfg.amountLabel, 'Amt');

  if (cfg.template === 'template2') {
    pushBytes(0x1b, 0x45, 1);
    pushLine(padLR(`${itemLbl} (${qtyLbl} x ${priceLbl})`, amtLbl));
    pushBytes(0x1b, 0x45, 0);
    dash();
  }
  d.items.forEach((it, idx) => {
    pushBytes(0x1b, 0x45, 1);
    pushLine(cfg.template === 'template1' ? `${idx + 1}. ${it.name}` : it.name);
    pushBytes(0x1b, 0x45, 0);
    const left = `  ${it.price.toLocaleString()} x ${it.qty}${it.unit ? ` ${it.unit}` : ''}`;
    pushLine(padLR(left, it.total.toLocaleString()));
  });
  dash();

  // Totals
  const subtotalLbl = lbl(cfg.subtotalLabel, 'Subtotal');
  const discountLbl = lbl(cfg.discountLabel, 'Discount');
  const feeLbl = lbl(cfg.feeLabel, 'Fee');
  const totalLbl = lbl(cfg.totalLabel, 'TOTAL');
  const paidLbl = lbl(cfg.paidLabel, 'Paid');
  const changeLbl = lbl(cfg.changeLabel, 'Change');
  const balanceLbl = lbl(cfg.balanceLabel, 'Balance');

  if (cfg.showDiscount || cfg.showFee) {
    const hasAdj = (d.discount > 0 && cfg.showDiscount) || (d.fee > 0 && cfg.showFee);
    if (hasAdj) {
      pushBytes(0x1b, 0x45, 1);
      pushLine(padLR(`${subtotalLbl}:`, `${d.subTotal.toLocaleString()} ${d.currency}`));
      pushBytes(0x1b, 0x45, 0);
      if (d.discount > 0 && cfg.showDiscount) {
        pushLine(padLR(`${discountLbl}:`, `-${d.discount.toLocaleString()} ${d.currency}`));
      }
      if (d.fee > 0 && cfg.showFee) {
        pushLine(padLR(`${feeLbl}:`, `+${d.fee.toLocaleString()} ${d.currency}`));
      }
    } else {
      pushBytes(0x1b, 0x45, 1, 0x1d, 0x21, 0x01);
      pushLine(padLR(`${totalLbl}:`, `${d.grandTotal.toLocaleString()} ${d.currency}`));
      pushBytes(0x1d, 0x21, 0x00, 0x1b, 0x45, 0);
    }
    pushLine(padLR(`${paidLbl}:`, `${d.paidAmt.toLocaleString()} ${d.currency}`));
    if (d.changeAmt > 0) {
      pushLine(padLR(`${changeLbl}:`, `${d.changeAmt.toLocaleString()} ${d.currency}`));
    }
    if (d.balanceAmt > 0) {
      pushBytes(0x1b, 0x45, 1);
      pushLine(padLR(`${balanceLbl}:`, `${d.balanceAmt.toLocaleString()} ${d.currency}`));
      pushBytes(0x1b, 0x45, 0);
    }
  } else {
    pushBytes(0x1b, 0x45, 1, 0x1d, 0x21, 0x01);
    pushLine(padLR(`${totalLbl}:`, `${d.grandTotal.toLocaleString()} ${d.currency}`));
    pushBytes(0x1d, 0x21, 0x00, 0x1b, 0x45, 0);
  }

  dash();
  pushLine(padLR(cfg.showReceiptNo ? `No: ${d.rNo}` : '', d.v.paymentMethod || 'CASH'));
  if (d.v.note) {
    pushLine(`Note: ${d.v.note}`);
  }

  const footerStyledEsc = getPrintableFooterLines(cfg);
  if (footerStyledEsc.length > 0) {
    dash();
    footerStyledEsc.forEach((fl) => {
      pushBytes(0x1b, 0x61, alignCode(fl.align), 0x1b, 0x45, fl.bold ? 1 : 0, 0x1b, 0x2d, fl.underline ? 1 : 0);
      pushLine(fl.text);
    });
    pushBytes(0x1b, 0x2d, 0, 0x1b, 0x45, 0, 0x1b, 0x61, 0);
  }

  const feedLines = Math.min(10, Math.max(1, Number(cfg.bottomFeedLines) || 3));
  pushBytes(0x1b, 0x64, feedLines);
  if (cfg.autoCut) {
    pushBytes(0x1d, 0x56, 0x42, 0x00);
  }

  const totalLen = chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

async function bindBtDeviceConnection(device: BtDeviceLike): Promise<string> {
  device.addEventListener('gattserverdisconnected', () => {
    btConnection.state.connected = false;
    btConnection.characteristic = null;
    emitBtState();
  });

  const server = await device.gatt!.connect();
  const services = await server.getPrimaryServices();
  let writableChar: BtCharacteristicLike | null = null;

  for (const svc of services) {
    try {
      const chars = await svc.getCharacteristics();
      for (const ch of chars) {
        if (ch.properties?.writeWithoutResponse || ch.properties?.write) {
          writableChar = ch;
          break;
        }
      }
      if (writableChar) break;
    } catch {
      // skip unreadable service
    }
  }

  if (!writableChar) {
    try {
      server.disconnect();
    } catch {
      // ignore
    }
    throw new Error('Bluetooth Printer ထဲတွင် Printable GATT Characteristic မတွေ့ပါ။');
  }

  btConnection.device = device;
  btConnection.characteristic = writableChar;
  btConnection.state.deviceName = device.name || btConnection.state.deviceName || 'Bluetooth Printer';
  btConnection.state.deviceId = device.id || btConnection.state.deviceId || '';
  btConnection.state.connected = true;
  localStorage.setItem('unpos_bt_printer_name', btConnection.state.deviceName);
  localStorage.setItem('unpos_bt_printer_id', btConnection.state.deviceId);
  emitBtState();
  return btConnection.state.deviceName;
}

export async function reconnectSavedBluetoothPrinter(): Promise<{ ok: boolean; deviceName?: string; message?: string }> {
  if (btConnection.state.connected && btConnection.characteristic && btConnection.device?.gatt?.connected) {
    return { ok: true, deviceName: btConnection.state.deviceName };
  }
  if (!isWebBluetoothSupported()) {
    return { ok: false, message: 'Web Bluetooth မရနိုင်ပါ' };
  }
  btConnection.state.connecting = true;
  btConnection.state.lastError = '';
  emitBtState();
  try {
    let targetDevice = btConnection.device;
    if (!targetDevice) {
      const bt = (navigator as unknown as { bluetooth?: { getDevices?: () => Promise<BtDeviceLike[]> } }).bluetooth;
      if (typeof bt?.getDevices === 'function') {
        const savedId = btConnection.state.deviceId || localStorage.getItem('unpos_bt_printer_id') || '';
        const devices = await bt.getDevices();
        targetDevice =
          (savedId ? devices.find((d) => d.id === savedId) : undefined) ||
          devices[0] ||
          null;
      }
    }
    if (!targetDevice?.gatt) {
      return { ok: false, message: 'ချိတ်ဆက်ထားသော Bluetooth Printer မတွေ့ပါ (+ Add Printer မှ ပြန်ချိတ်ပါ)' };
    }
    const name = await bindBtDeviceConnection(targetDevice);
    return { ok: true, deviceName: name };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Printer ပြန်ချိတ်၍ မရပါ';
    btConnection.state.lastError = msg;
    btConnection.state.connected = false;
    emitBtState();
    return { ok: false, message: msg };
  } finally {
    btConnection.state.connecting = false;
    emitBtState();
  }
}

export async function connectBluetoothThermalPrinter(): Promise<{ ok: boolean; deviceName?: string; message?: string }> {
  if (!isWebBluetoothSupported()) {
    return {
      ok: false,
      message: 'ဤ Browser တွင် Web Bluetooth မရပါ (Android Chrome / Desktop Chrome / Edge ကို HTTPS ဖြင့် အသုံးပြုပါ)။ Browser Print ကိုတော့ ပုံမှန်အတိုင်း သုံးနိုင်ပါသည်။',
    };
  }
  btConnection.state.connecting = true;
  btConnection.state.lastError = '';
  emitBtState();

  try {
    const bt = (navigator as unknown as {
      bluetooth: {
        requestDevice: (opts: { acceptAllDevices: boolean; optionalServices: string[] }) => Promise<BtDeviceLike>;
      };
    }).bluetooth;

    const device = await bt.requestDevice({
      acceptAllDevices: true,
      optionalServices: KNOWN_BT_PRINTER_SERVICES,
    });

    const deviceName = await bindBtDeviceConnection(device);
    return { ok: true, deviceName };
  } catch (err: unknown) {
    const isCancelled = err instanceof Error && err.name === 'NotFoundError';
    const msg = isCancelled
      ? 'Bluetooth Printer ရွေးချယ်ခြင်း ပယ်ဖျက်လိုက်ပါသည်။'
      : err instanceof Error
        ? err.message
        : 'Bluetooth ချိတ်ဆက်မှု မအောင်မြင်ပါ';
    btConnection.state.lastError = msg;
    // Keep existing connected printer intact if user cancelled switching printers
    if (!isCancelled || !btConnection.characteristic) {
      btConnection.state.connected = Boolean(btConnection.device?.gatt?.connected && btConnection.characteristic);
    }
    emitBtState();
    return { ok: false, message: msg };
  } finally {
    btConnection.state.connecting = false;
    emitBtState();
  }
}

export function disconnectBluetoothThermalPrinter() {
  try {
    if (btConnection.device?.gatt?.connected) {
      btConnection.device.gatt.disconnect();
    }
  } catch {
    // ignore
  }
  btConnection.state.connected = false;
  btConnection.characteristic = null;
  emitBtState();
}

export async function sendEscPosViaBluetooth(
  bytes: Uint8Array,
  speed: ReceiptSettings['printSpeed'] = 'fast'
): Promise<{ ok: boolean; message?: string }> {
  if (!btConnection.state.connected || !btConnection.characteristic) {
    return { ok: false, message: 'Bluetooth Printer ချိတ်ဆက်မထားပါ' };
  }
  btConnection.state.printing = true;
  emitBtState();
  try {
    const ch = btConnection.characteristic;
    const canNoResp = Boolean(
      ch.properties?.writeWithoutResponse && typeof ch.writeValueWithoutResponse === 'function'
    );

    const makeChunk = (start: number, end: number): Uint8Array<ArrayBuffer> => {
      const len = Math.max(0, Math.min(bytes.length, end) - start);
      const out = new Uint8Array(new ArrayBuffer(len));
      out.set(bytes.subarray(start, start + len));
      return out;
    };

    const writeChunk = async (slice: Uint8Array<ArrayBuffer>) => {
      if (canNoResp && typeof ch.writeValueWithoutResponse === 'function') {
        await ch.writeValueWithoutResponse(slice);
      } else if (typeof ch.writeValueWithResponse === 'function') {
        await ch.writeValueWithResponse(slice);
      } else if (typeof ch.writeValue === 'function') {
        await ch.writeValue(slice);
      }
    };

    let chunkSize = speed === 'fast' ? 240 : speed === 'balanced' ? 160 : 80;
    const delayMs = speed === 'fast' ? 3 : speed === 'balanced' ? 7 : 15;
    const yieldEvery = speed === 'fast' ? 3 : 1;

    // Auto-negotiate highest supported BLE write packet size on first chunk
    let offset = 0;
    const candidates = [chunkSize, 180, 120, 64, 20].filter(
      (sz, idx, arr) => sz <= chunkSize && arr.indexOf(sz) === idx
    );
    let negotiated = false;
    for (const candidate of candidates) {
      try {
        const firstSlice = makeChunk(0, candidate);
        await writeChunk(firstSlice);
        chunkSize = candidate;
        offset = firstSlice.length;
        negotiated = true;
        break;
      } catch {
        // step down packet size if controller/device rejects larger MTU
      }
    }
    if (!negotiated) {
      throw new Error('Bluetooth Printer ထံ Data ပို့၍ မရပါ');
    }

    let packetIdx = 1;
    while (offset < bytes.length) {
      const slice = makeChunk(offset, offset + chunkSize);
      await writeChunk(slice);
      offset += slice.length;
      if (delayMs > 0 && packetIdx % yieldEvery === 0) {
        await new Promise((res) => setTimeout(res, delayMs));
      }
      packetIdx += 1;
    }
    return { ok: true };
  } catch (err: unknown) {
    btConnection.state.connected = false;
    return { ok: false, message: err instanceof Error ? err.message : 'Bluetooth Print ပို့၍ မရပါ' };
  } finally {
    btConnection.state.printing = false;
    emitBtState();
  }
}

function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Safe iframe-based print engine (never uses window.open or popups)
export function printReceiptInHiddenIframe(
  order: OrderRecord,
  cfg: ReceiptSettings
): Promise<{ ok: boolean; error?: string }> {
  return new Promise((resolve) => {
    try {
      if (typeof document === 'undefined') {
        resolve({ ok: false, error: 'Document unavailable for Browser Print' });
        return;
      }
      const d = normalizeReceiptPrintData(order, cfg);
      const bodyWidth = cfg.paperWidth === '58mm' ? '50mm' : '72mm';
      const headerAlignCss = cfg.headerAlign === 'left' ? 'left' : cfg.headerAlign === 'right' ? 'right' : 'center';
      const footerAlignCss = cfg.footerAlign === 'left' ? 'left' : cfg.footerAlign === 'right' ? 'right' : 'center';

      const logoHtml =
        cfg.headerLogo === 'custom' && cfg.headerLogoDataUrl
          ? `<div style="text-align:${headerAlignCss};margin-bottom:4px;"><img src="${escapeHtml(cfg.headerLogoDataUrl)}" style="width:48px;height:48px;object-fit:contain;" /></div>`
          : '';

      const headersHtml = getPrintableHeaderLines(cfg)
        .map((line) => {
          const sz = Math.round(line.fontSize * 0.8);
          const fw = line.bold ? '700' : '400';
          const fs = line.italic ? 'italic' : 'normal';
          const td = line.underline ? 'underline' : 'none';
          const fcss = getReceiptFontCss(line.fontDesign);
          return `<div style="text-align:${line.align};font-size:${sz}px;font-weight:${fw};font-style:${fs};text-decoration:${td};font-family:${fcss};line-height:1.3;">${escapeHtml(line.text)}</div>`;
        })
        .join('');

      const lbl = (val: string | undefined, fallback: string) => (val && val.trim() ? val.trim() : fallback);
      const itemLbl = lbl(cfg.itemLabel, 'အမည်');
      const qtyLbl = lbl(cfg.qtyLabel, 'ဦးရေ');
      const priceLbl = lbl(cfg.priceLabel, 'ဈေး');
      const amountLbl = lbl(cfg.amountLabel, 'သင့်ငွေ');
      const subtotalLbl = lbl(cfg.subtotalLabel, 'Subtotal');
      const discountLbl = lbl(cfg.discountLabel, 'Discount');
      const feeLbl = lbl(cfg.feeLabel, 'Fee');
      const totalLbl = lbl(cfg.totalLabel, 'TOTAL');
      const paidLbl = lbl(cfg.paidLabel, 'Paid');
      const changeLbl = lbl(cfg.changeLabel, 'Change');
      const balanceLbl = lbl(cfg.balanceLabel, 'ကျန်ငွေ');

      const itemsHtml =
        cfg.template === 'template1'
          ? `<tbody>${d.items
              .map(
                (it, idx) => `
          <tr>
            <td style="padding:4px 0;vertical-align:top;">
              <div style="font-weight:600;">${idx + 1}. ${escapeHtml(it.name)}</div>
              <div style="font-size:11px;color:#333;">${it.price.toLocaleString()} x ${it.qty} ${escapeHtml(it.unit)}</div>
            </td>
            <td style="padding:4px 0;text-align:right;vertical-align:top;font-weight:700;">${it.total.toLocaleString()}</td>
          </tr>`
              )
              .join('')}</tbody>`
          : `<thead>
          <tr style="border-bottom:1px dashed #000;font-size:11px;">
            <th style="text-align:left;padding-bottom:3px;">${escapeHtml(itemLbl)}</th>
            <th style="text-align:center;padding-bottom:3px;">${escapeHtml(qtyLbl)}</th>
            <th style="text-align:right;padding-bottom:3px;">${escapeHtml(priceLbl)}</th>
            <th style="text-align:right;padding-bottom:3px;">${escapeHtml(amountLbl)}</th>
          </tr>
        </thead>
        <tbody>${d.items
          .map(
            (it) => `
          <tr>
            <td style="padding:3px 2px 3px 0;vertical-align:top;font-weight:600;">${escapeHtml(it.name)}</td>
            <td style="padding:3px 2px;vertical-align:top;text-align:center;">${it.qty}${it.unit ? ` ${escapeHtml(it.unit)}` : ''}</td>
            <td style="padding:3px 2px;vertical-align:top;text-align:right;">${it.price.toLocaleString()}</td>
            <td style="padding:3px 0;vertical-align:top;text-align:right;font-weight:700;">${it.total.toLocaleString()}</td>
          </tr>`
          )
          .join('')}</tbody>`;

      const footersHtml = getPrintableFooterLines(cfg)
        .map((line) => {
          const sz = Math.round(line.fontSize * 0.85);
          const fw = line.bold ? '700' : '400';
          const fs = line.italic ? 'italic' : 'normal';
          const td = line.underline ? 'underline' : 'none';
          const fcss = getReceiptFontCss(line.fontDesign);
          return `<div style="text-align:${line.align};font-size:${sz}px;font-weight:${fw};font-style:${fs};text-decoration:${td};font-family:${fcss};line-height:1.35;">${escapeHtml(line.text)}</div>`;
        })
        .join('');

      const bodyScale = (Number(cfg.bodyFontSize) || 18) / 18;
      const bodyPx = Math.round(12 * bodyScale);
      const padMm = Math.max(1, Math.round((Number(cfg.paperSpacing) || 12) / 4));
      const lineMul = Math.min(2.0, Math.max(1.0, Number(cfg.lineSpacing) || 1.3));

      const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Receipt ${escapeHtml(d.rNo)}</title>
  <style>
    @page { size: ${cfg.paperWidth} auto; margin: ${padMm}mm; }
    body { font-family: 'Padauk', 'Segoe UI', Tahoma, sans-serif; width: ${bodyWidth}; margin: 0 auto; color: #000; font-size: ${bodyPx}px; line-height: ${lineMul}; padding: ${Math.round((Number(cfg.paperSpacing) || 12) * 0.5)}px; }
    .line { border-top: 1px dashed #000; margin: 6px 0; }
    table { width: 100%; border-collapse: collapse; }
  </style>
</head>
<body>
  <div style="text-align:${headerAlignCss};">
    ${logoHtml}
    ${headersHtml}
  </div>
  <div class="line"></div>
  <div style="font-size:11px;line-height:1.4;">
    <div><b>Date:</b> ${escapeHtml(formatDateTimeDisplay(d.ts))}</div>
    <div><b>${d.isPurchase ? 'Supplier' : 'Customer'}:</b> ${escapeHtml(d.v.customerName || 'Not Register')}</div>
    <div><b>Cashier:</b> ${escapeHtml(d.v.cashierName || '-')}</div>
  </div>
  <div class="line"></div>
  <table>${itemsHtml}</table>
  <div class="line"></div>
  <table>
    ${cfg.showDiscount || cfg.showFee
      ? `${(d.discount > 0 && cfg.showDiscount) || (d.fee > 0 && cfg.showFee)
          ? `<tr style="font-size:14px;font-weight:700;"><td>${escapeHtml(subtotalLbl)}:</td><td style="text-align:right;">${d.subTotal.toLocaleString()} ${escapeHtml(d.currency)}</td></tr>
    ${d.discount > 0 && cfg.showDiscount ? `<tr><td>${escapeHtml(discountLbl)}:</td><td style="text-align:right;">-${d.discount.toLocaleString()} ${escapeHtml(d.currency)}</td></tr>` : ''}
    ${d.fee > 0 && cfg.showFee ? `<tr><td>${escapeHtml(feeLbl)}:</td><td style="text-align:right;">+${d.fee.toLocaleString()} ${escapeHtml(d.currency)}</td></tr>` : ''}`
          : `<tr style="font-size:14px;font-weight:700;"><td>${escapeHtml(totalLbl)}:</td><td style="text-align:right;">${d.grandTotal.toLocaleString()} ${escapeHtml(d.currency)}</td></tr>`}
    <tr><td>${escapeHtml(paidLbl)}:</td><td style="text-align:right;">${d.paidAmt.toLocaleString()} ${escapeHtml(d.currency)}</td></tr>
    ${d.changeAmt > 0 ? `<tr><td>${escapeHtml(changeLbl)}:</td><td style="text-align:right;">${d.changeAmt.toLocaleString()} ${escapeHtml(d.currency)}</td></tr>` : ''}
    ${d.balanceAmt > 0 ? `<tr style="font-weight:700;"><td>${escapeHtml(balanceLbl)}:</td><td style="text-align:right;">${d.balanceAmt.toLocaleString()} ${escapeHtml(d.currency)}</td></tr>` : ''}`
      : `<tr style="font-size:14px;font-weight:700;"><td>${escapeHtml(totalLbl)}:</td><td style="text-align:right;">${d.grandTotal.toLocaleString()} ${escapeHtml(d.currency)}</td></tr>`}
  </table>
  <div class="line"></div>
  <div style="font-size:11px;line-height:1.4;">
    <table>
      <tr>
        <td>${cfg.showReceiptNo ? `<b>No:</b> ${escapeHtml(d.rNo)}` : ''}</td>
        <td style="text-align:right;font-weight:600;">${escapeHtml(d.v.paymentMethod || 'CASH')}</td>
      </tr>
    </table>
    ${d.v.note ? `<div style="margin-top:2px;"><b>Note:</b> ${escapeHtml(d.v.note)}</div>` : ''}
  </div>
  ${cfg.footerLines.length > 0 ? `<div class="line"></div><div style="text-align:${footerAlignCss};margin-top:6px;">${footersHtml}</div>` : ''}
</body>
</html>`;

      const iframe = document.createElement('iframe');
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      iframe.setAttribute('aria-hidden', 'true');
      document.body.appendChild(iframe);

      const doc = iframe.contentDocument || iframe.contentWindow?.document;
      if (!doc || !iframe.contentWindow) {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
        resolve({ ok: false, error: 'Browser Print ဖွင့်၍ မရပါ' });
        return;
      }

      doc.open();
      doc.write(html);
      doc.close();

      setTimeout(() => {
        let ok = false;
        let errorMsg: string | undefined;
        try {
          if (typeof iframe.contentWindow?.print !== 'function') {
            throw new Error('Browser Print function မရနိုင်ပါ');
          }
          iframe.contentWindow.focus();
          iframe.contentWindow.print();
          ok = true;
        } catch (err: unknown) {
          errorMsg = err instanceof Error ? err.message : 'Browser Print ထုတ်၍ မရပါ';
        }
        setTimeout(() => {
          if (iframe.parentNode) {
            iframe.parentNode.removeChild(iframe);
          }
        }, 1500);
        resolve({ ok, error: errorMsg });
      }, 150);
    } catch (err: unknown) {
      resolve({ ok: false, error: err instanceof Error ? err.message : 'Browser Print ထုတ်၍ မရပါ' });
    }
  });
}

export async function printReceiptSmart(
  order: OrderRecord,
  options: { forceBrowser?: boolean; session?: Partial<UserSession> | null; onNotice?: (msg: string, isError?: boolean) => void } = {}
): Promise<{ ok: boolean; mode: 'bluetooth' | 'browser'; error?: string }> {
  const cfg = getReceiptSettings(options.session);

  if (options.forceBrowser || cfg.printerMode === 'browser') {
    const br = await printReceiptInHiddenIframe(order, cfg);
    if (br.ok) {
      options.onNotice?.('Browser / System Print ဖြင့် Print ထုတ်ပြီးပါပြီ။', false);
      return { ok: true, mode: 'browser' };
    }
    const errMsg = br.error || 'Browser Print ထုတ်၍ မရပါ';
    options.onNotice?.(errMsg, true);
    return { ok: false, mode: 'browser', error: errMsg };
  }

  if (!btConnection.state.connected || !btConnection.characteristic) {
    const reconnected = await reconnectSavedBluetoothPrinter();
    if (!reconnected.ok) {
      const msg =
        'Bluetooth Printer ချိတ်ဆက်မထားပါ။ Print Settings > Add Printer မှ ချိတ်ဆက်ပါ (သို့) Browser Mode ပြောင်းပါ။';
      options.onNotice?.(msg, true);
      return { ok: false, mode: 'bluetooth', error: msg };
    }
  }

  try {
    const bytes =
      cfg.printerMode === 'text'
        ? buildEscPosTextBytes(order, cfg)
        : convertThermalCanvasToEscPos(renderReceiptToThermalCanvas(order, cfg), cfg);
    const res = await sendEscPosViaBluetooth(bytes, cfg.printSpeed);
    if (res.ok) {
      const modeLabel = cfg.printerMode === 'text' ? 'Fast Text Mode' : 'Thermal Image Mode';
      options.onNotice?.(
        `Bluetooth Printer (${btConnection.state.deviceName} · ${modeLabel}) ဖြင့် Print ထုတ်ပြီးပါပြီ။`,
        false
      );
      return { ok: true, mode: 'bluetooth' };
    }
    const errMsg = res.message || 'Bluetooth Print ထုတ်၍ မရပါ';
    options.onNotice?.(`Bluetooth Print မအောင်မြင်ပါ (${errMsg})`, true);
    return { ok: false, mode: 'bluetooth', error: errMsg };
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : 'Print ထုတ်၍ မရပါ';
    options.onNotice?.(`Print မအောင်မြင်ပါ (${errMsg})`, true);
    return { ok: false, mode: 'bluetooth', error: errMsg };
  }
}
