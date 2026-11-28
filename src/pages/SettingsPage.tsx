import React, { useEffect, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlignLeft,
  Bluetooth,
  ChevronDown,
  ChevronRight,
  Layers,
  List,
  MoveHorizontal,
  Plus,
  Printer,
  Receipt,
  RotateCcw,
  Scissors,
  Sun,
  Tag,
  Type,
} from 'lucide-react';
import { ReceiptPreviewCard } from '../components/ReceiptPreviewCard';
import { changeUserPassword } from '../lib/api';
import { dateKeyFromMs, getCurrencySymbol, setCurrencySymbol, toCsvString, triggerFileDownload } from '../lib/format';
import { IDB_STORES, idbClear, idbGetAll, idbPutMany, type IdbStoreName } from '../lib/idb';
import {
  buildSampleReceiptOrder,
  connectBluetoothThermalPrinter,
  disconnectBluetoothThermalPrinter,
  getReceiptFontCss,
  getReceiptFontLabel,
  getReceiptSettings,
  getThermalPrinterState,
  isWebBluetoothSupported,
  printReceiptSmart,
  RECEIPT_FONT_DESIGNS,
  reconnectSavedBluetoothPrinter,
  saveReceiptSettings,
  subscribeThermalPrinterState,
} from '../lib/printer';
import {
  batchImportContacts,
  batchImportExpenses,
  batchImportProducts,
  compressImageFileToDataUrl,
} from '../lib/sync';
import type {
  ExpenseRecord,
  MasterItem,
  OrderRecord,
  Product,
  ReceiptLineStyle,
  ReceiptSettings,
  SettingsSubpage,
  StockAdjustment,
  ThermalPrinterState,
  UserSession,
} from '../types';

interface SettingsPageProps {
  session: UserSession;
  products: Product[];
  orders: OrderRecord[];
  customers: MasterItem[];
  suppliers: MasterItem[];
  expenses: ExpenseRecord[];
  stockAdjustments: StockAdjustment[];
  pendingCount: number;
  onSyncNow: () => Promise<void>;
  onPullCloud: () => Promise<void>;
  onRefreshData: () => Promise<void>;
  onNotice: (msg: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
}

const CURRENCY_PRESETS = ['Ks', 'ကျပ်', 'MMK', 'THB', '฿', '$', 'USD', 'SGD'];

const LOGO_OPTIONS: Array<{ key: ReceiptSettings['headerLogo']; label: string }> = [
  { key: '', label: 'None' },
  { key: 'store', label: '🏪 Store' },
  { key: 'food', label: '🍜 Food' },
  { key: 'coffee', label: '☕ Coffee' },
];

export const SettingsPage: React.FC<SettingsPageProps> = ({
  session,
  products,
  orders,
  customers,
  suppliers,
  expenses,
  stockAdjustments,
  pendingCount,
  onSyncNow,
  onPullCloud,
  onRefreshData,
  onNotice,
}) => {
  const isCashier = String(session.role || '').toUpperCase() === 'CASHIER';
  const [subpage, setSubpage] = useState<SettingsSubpage>('menu');
  type PrintSection =
    | 'list'
    | 'add_printer'
    | 'print_mode'
    | 'choose_template'
    | 'header_design'
    | 'footer_design'
    | 'label_text'
    | 'font_size'
    | 'paper_spacing'
    | 'bottom_feed'
    | 'print_receipt'
    | 'line_spacing'
    | 'print_brightness';
  const [printSection, setPrintSection] = useState<PrintSection>('list');
  const [receiptCfg, setReceiptCfg] = useState<ReceiptSettings>(() => getReceiptSettings(session));
  const [selectedHeaderIdx, setSelectedHeaderIdx] = useState(0);
  const [selectedFooterIdx, setSelectedFooterIdx] = useState(0);
  const [fontPickerTarget, setFontPickerTarget] = useState<'header' | 'footer' | null>(null);
  const [btState, setBtState] = useState<ThermalPrinterState>(() => getThermalPrinterState());
  const [currencyInput, setCurrencyInput] = useState(() => getCurrencySymbol());
  const [oldPass, setOldPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [savingPass, setSavingPass] = useState(false);
  const [importingExcel, setImportingExcel] = useState<
    'products' | 'customers' | 'suppliers' | 'expenses' | null
  >(null);

  useEffect(() => {
    return subscribeThermalPrinterState(setBtState);
  }, []);

  const updateCfg = (patch: Partial<ReceiptSettings>) => {
    const next = saveReceiptSettings(patch, session);
    setReceiptCfg(next);
  };

  const renderLineDesignEditor = (opts: {
    target: 'header' | 'footer';
    title: string;
    lines: ReceiptLineStyle[];
    selectedIdx: number;
    onSelectIdx: (idx: number) => void;
    onUpdateLines: (next: ReceiptLineStyle[]) => void;
    minSize: number;
    maxSize: number;
    defaultNewText: string;
    defaultNewSize: number;
    allowEmpty?: boolean;
    topSlot?: React.ReactNode;
  }) => {
    const safeIdx =
      opts.lines.length === 0 ? -1 : Math.min(Math.max(0, opts.selectedIdx), opts.lines.length - 1);
    const activeLine = safeIdx >= 0 ? opts.lines[safeIdx] : null;
    const pickerOpen = fontPickerTarget === opts.target;

    const patchActiveLine = (patch: Partial<ReceiptLineStyle>) => {
      if (safeIdx < 0) return;
      const next = opts.lines.map((l, i) => (i === safeIdx ? { ...l, ...patch } : l));
      opts.onUpdateLines(next);
    };

    const handleAddLine = () => {
      const nextLine: ReceiptLineStyle = {
        text: opts.defaultNewText,
        fontDesign: activeLine?.fontDesign || 'default',
        fontSize: opts.defaultNewSize,
        bold: opts.target === 'header',
        italic: false,
        underline: false,
        align: activeLine?.align || 'center',
      };
      const next = [...opts.lines, nextLine];
      opts.onUpdateLines(next);
      opts.onSelectIdx(next.length - 1);
    };

    const handleRemoveLine = (idx: number) => {
      if (!opts.allowEmpty && opts.lines.length <= 1) return;
      const next = opts.lines.filter((_, i) => i !== idx);
      opts.onUpdateLines(next);
      opts.onSelectIdx(Math.max(0, Math.min(idx, next.length - 1)));
    };

    return (
      <div className="p-4 rounded-2xl border border-slate-200 bg-white space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="font-bold text-sm text-slate-900">{opts.title}</div>
          <button
            type="button"
            onClick={handleAddLine}
            className="px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold text-xs"
          >
            + စာကြောင်းထည့်
          </button>
        </div>

        {opts.topSlot}

        {/* Interactive Tap-to-Select Preview Box */}
        <div className="receipt-paper-surface rounded-2xl border border-slate-200 p-3 space-y-1.5">
          {opts.lines.length === 0 ? (
            <div className="text-center py-4 text-xs text-slate-400">
              စာသား မထည့်ရသေးပါ (+ စာကြောင်းထည့် ကိုနှိပ်ပါ)
            </div>
          ) : (
            opts.lines.map((line, idx) => {
              const isSelected = idx === safeIdx;
              const alignCls =
                line.align === 'left' ? 'text-left' : line.align === 'right' ? 'text-right' : 'text-center';
              const displayPx = Math.min(40, Math.max(11, Math.round(line.fontSize * 0.85)));
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => opts.onSelectIdx(idx)}
                  style={
                    isSelected
                      ? { backgroundColor: 'var(--app-accent-soft)', borderColor: 'var(--app-accent-soft-border)' }
                      : undefined
                  }
                  className={`w-full px-3 py-1.5 rounded-xl border transition ${alignCls} ${
                    isSelected
                      ? 'border-indigo-300 shadow-2xs'
                      : 'border-transparent hover:bg-slate-50'
                  }`}
                >
                  <div
                    className={`${line.bold ? 'font-bold' : 'font-normal'} ${line.italic ? 'italic' : ''} ${
                      line.underline ? 'underline underline-offset-2' : ''
                    } text-slate-900 leading-snug break-words`}
                    style={{
                      fontSize: `${displayPx}px`,
                      fontFamily: getReceiptFontCss(line.fontDesign),
                    }}
                  >
                    {line.text.trim() ? line.text : <span className="text-slate-400 text-xs">(စာသားမရှိပါ)</span>}
                  </div>
                </button>
              );
            })
          )}
        </div>

        {activeLine && (
          <div className="space-y-2.5 pt-1">
            {/* Selected Line Text Edit */}
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={activeLine.text}
                onChange={(e) => patchActiveLine({ text: e.target.value })}
                placeholder={`Line ${safeIdx + 1} စာသားရိုက်ထည့်ပါ...`}
                className="flex-1 px-3 py-2.5 rounded-xl border border-slate-300 text-xs sm:text-sm font-medium"
              />
              {(opts.allowEmpty || opts.lines.length > 1) && (
                <button
                  type="button"
                  onClick={() => handleRemoveLine(safeIdx)}
                  title="စာကြောင်းဖျက်ရန်"
                  className="w-10 h-10 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold shrink-0"
                >
                  ✕
                </button>
              )}
            </div>

            {/* Font Selector Card */}
            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3 space-y-2">
              <button
                type="button"
                onClick={() => setFontPickerTarget(pickerOpen ? null : opts.target)}
                className="w-full flex items-center justify-between text-left"
              >
                <div>
                  <div className="text-[11px] font-semibold text-slate-500">Font</div>
                  <div
                    className="text-sm font-bold text-indigo-700 mt-0.5"
                    style={{ fontFamily: getReceiptFontCss(activeLine.fontDesign) }}
                  >
                    {getReceiptFontLabel(activeLine.fontDesign)}
                  </div>
                </div>
                <span className="text-xs font-bold text-slate-500 px-2 py-1 rounded-lg bg-white border border-slate-200">
                  {pickerOpen ? 'ပိတ်မည် ∧' : 'ရွေးရန် ∨'}
                </span>
              </button>

              {pickerOpen && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1 border-t border-slate-200">
                  {RECEIPT_FONT_DESIGNS.map((fd) => {
                    const active = activeLine.fontDesign === fd.key;
                    return (
                      <button
                        key={fd.key}
                        type="button"
                        onClick={() => {
                          patchActiveLine({ fontDesign: fd.key });
                          setFontPickerTarget(null);
                        }}
                        className={`px-3 py-2 rounded-xl border text-left transition flex items-center justify-between gap-2 ${
                          active
                            ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                            : 'bg-white text-slate-800 border-slate-200 hover:border-indigo-300'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold truncate" style={{ fontFamily: fd.css }}>
                            {fd.label}
                          </div>
                          <div
                            className={`text-[11px] truncate ${active ? 'text-indigo-100' : 'text-slate-500'}`}
                            style={{ fontFamily: fd.css }}
                          >
                            နမူနာ စာသား Abc 123
                          </div>
                        </div>
                        {active && <span className="text-xs font-bold shrink-0">✓</span>}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Font Size Card */}
            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3 space-y-1.5">
              <div className="text-xs font-semibold text-slate-700 tabular-nums">
                Font Size ({activeLine.fontSize})
              </div>
              <input
                type="range"
                min={opts.minSize}
                max={opts.maxSize}
                value={activeLine.fontSize}
                onChange={(e) => patchActiveLine({ fontSize: Number(e.target.value) || opts.defaultNewSize })}
                className="w-full accent-indigo-600"
              />
            </div>

            {/* Bold / Style Card */}
            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3 flex items-center justify-between gap-2 flex-wrap">
              <label className="flex items-center gap-2 font-bold text-xs sm:text-sm text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={activeLine.bold}
                  onChange={(e) => patchActiveLine({ bold: e.target.checked })}
                  className="w-4 h-4 rounded accent-indigo-600"
                />
                <span>Bold (စာလုံးထူ)</span>
              </label>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => patchActiveLine({ italic: !activeLine.italic })}
                  className={`px-2.5 py-1 rounded-lg border text-xs font-semibold italic transition ${
                    activeLine.italic
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-white text-slate-700 border-slate-200'
                  }`}
                >
                  I Italic
                </button>
                <button
                  type="button"
                  onClick={() => patchActiveLine({ underline: !activeLine.underline })}
                  className={`px-2.5 py-1 rounded-lg border text-xs font-semibold underline transition ${
                    activeLine.underline
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-white text-slate-700 border-slate-200'
                  }`}
                >
                  U Line
                </button>
              </div>
            </div>

            {/* Align Card */}
            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3 space-y-1.5">
              <div className="text-xs font-semibold text-slate-700">Align</div>
              <div className="grid grid-cols-3 gap-2">
                {(['left', 'center', 'right'] as const).map((al) => {
                  const active = activeLine.align === al;
                  return (
                    <button
                      key={al}
                      type="button"
                      onClick={() => patchActiveLine({ align: al })}
                      className={`py-2 rounded-xl border text-xs font-bold capitalize transition ${
                        active
                          ? 'bg-indigo-50 text-indigo-700 border-indigo-500 shadow-2xs'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {al}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  const handleConnectBt = async () => {
    const res = await connectBluetoothThermalPrinter();
    if (res.ok) {
      onNotice(`Bluetooth Printer (${res.deviceName}) ကို ချိတ်ဆက်ပြီးပါပြီ။`, 'success');
    } else if (res.message) {
      onNotice(res.message, res.message.includes('ပယ်ဖျက်') ? 'warning' : 'error');
    }
  };

  const handleReconnectBt = async () => {
    const res = await reconnectSavedBluetoothPrinter();
    if (res.ok) {
      onNotice(`Bluetooth Printer (${res.deviceName}) ကို ပြန်လည်ချိတ်ဆက်ပြီးပါပြီ။`, 'success');
    } else if (res.message) {
      onNotice(res.message, 'warning');
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageFileToDataUrl(file, 360, 80 * 1024);
      updateCfg({ headerLogo: 'custom', headerLogoDataUrl: dataUrl });
    } catch (err: unknown) {
      onNotice(err instanceof Error ? err.message : 'Logo ပုံထည့်၍ မရပါ', 'error');
    }
    e.target.value = '';
  };

  const handleExportCsv = (
    kind: 'products' | 'vouchers' | 'purchases' | 'customers' | 'suppliers' | 'expenses'
  ) => {
    const dateTag = dateKeyFromMs().replace(/-/g, '');
    if (kind === 'products') {
      const csv = toCsvString(
        ['Name', 'Group', 'Barcode', 'Unit', 'PurchasePrice', 'SellingPrice', 'Quantity', 'AlertQty'],
        products.map((p) => [
          p.name,
          p.groupName,
          p.barcode,
          p.unit,
          p.purchasePrice,
          p.sellingPrice,
          p.quantity,
          p.alertQuantity,
        ])
      );
      triggerFileDownload(`unpos_products_${dateTag}.csv`, csv);
    } else if (kind === 'customers') {
      const csv = toCsvString(
        ['Name', 'Phone', 'Address'],
        customers.map((c) => [c.name, c.phone || '', c.address || ''])
      );
      triggerFileDownload(`unpos_customers_${dateTag}.csv`, csv);
    } else if (kind === 'suppliers') {
      const csv = toCsvString(
        ['Name', 'Phone', 'Address'],
        suppliers.map((s) => [s.name, s.phone || '', s.address || ''])
      );
      triggerFileDownload(`unpos_suppliers_${dateTag}.csv`, csv);
    } else if (kind === 'vouchers' || kind === 'purchases') {
      const isPurch = kind === 'purchases';
      const csv = toCsvString(
        [
          'ReceiptNo',
          'Date',
          isPurch ? 'Supplier' : 'Customer',
          'Payment',
          'TotalAmount',
          'PaidAmount',
          'Balance',
          'Discount',
          'Note',
        ],
        orders
          .filter((o) => Boolean(o.voucher?.isPurchase) === isPurch && !o.voucher?.isDeleted)
          .map((o) => [
            o.voucher.receiptNo,
            new Date(o.voucher.timestamp || o.createdAt).toLocaleString(),
            o.voucher.customerName,
            o.voucher.paymentMethod,
            o.voucher.totalAmount,
            o.voucher.paidAmount,
            o.voucher.balanceAmount,
            o.voucher.discount,
            o.voucher.note,
          ])
      );
      triggerFileDownload(`unpos_${isPurch ? 'purchases' : 'sales'}_${dateTag}.csv`, csv);
    } else if (kind === 'expenses') {
      const csv = toCsvString(
        ['Title', 'Category', 'Amount', 'PaymentMethod', 'Date', 'Note'],
        expenses.map((e) => [e.title, e.category, e.amount, e.paymentMethod, e.dateString, e.note])
      );
      triggerFileDownload(`unpos_expenses_${dateTag}.csv`, csv);
    }
    onNotice(`${kind} CSV Export လုပ်ပြီးပါပြီ။`, 'success');
  };

  const handleExportAllCsvs = () => {
    (['products', 'customers', 'suppliers', 'vouchers', 'purchases', 'expenses'] as const).forEach((k) =>
      handleExportCsv(k)
    );
  };

  const handleExportAllXlsx = () => {
    const wb = XLSX.utils.book_new();
    const prodRows = products.map((p) => ({
      Name: p.name,
      Group: p.groupName,
      Barcode: p.barcode,
      Unit: p.unit,
      PurchasePrice: p.purchasePrice,
      SellingPrice: p.sellingPrice,
      Quantity: p.quantity,
      AlertQty: p.alertQuantity,
    }));
    const custRows = customers.map((c) => ({
      Name: c.name,
      Phone: c.phone || '',
      Address: c.address || '',
      Note: c.note || '',
    }));
    const supRows = suppliers.map((s) => ({
      Name: s.name,
      Phone: s.phone || '',
      Address: s.address || '',
      Note: s.note || '',
    }));
    const salesRows = orders
      .filter((o) => !o.voucher?.isPurchase && !o.voucher?.isDeleted)
      .map((o) => ({
        ReceiptNo: o.voucher.receiptNo,
        Date: new Date(o.voucher.timestamp || o.createdAt).toLocaleString(),
        Customer: o.voucher.customerName,
        Payment: o.voucher.paymentMethod,
        TotalAmount: o.voucher.totalAmount,
        PaidAmount: o.voucher.paidAmount,
        Balance: o.voucher.balanceAmount,
        Discount: o.voucher.discount,
        Note: o.voucher.note,
      }));
    const purchaseRows = orders
      .filter((o) => Boolean(o.voucher?.isPurchase) && !o.voucher?.isDeleted)
      .map((o) => ({
        ReceiptNo: o.voucher.receiptNo,
        Date: new Date(o.voucher.timestamp || o.createdAt).toLocaleString(),
        Supplier: o.voucher.customerName,
        Payment: o.voucher.paymentMethod,
        TotalAmount: o.voucher.totalAmount,
        PaidAmount: o.voucher.paidAmount,
        Balance: o.voucher.balanceAmount,
        Discount: o.voucher.discount,
        Note: o.voucher.note,
      }));
    const expRows = expenses.map((e) => ({
      Title: e.title,
      Category: e.category,
      Amount: e.amount,
      PaymentMethod: e.paymentMethod,
      Date: e.dateString,
      Note: e.note,
    }));

    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(prodRows), 'Products');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(custRows), 'Customers');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(supRows), 'Suppliers');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(salesRows), 'Sales');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(purchaseRows), 'Purchases');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(expRows), 'Expenses');

    const dateTag = dateKeyFromMs().replace(/-/g, '');
    XLSX.writeFile(wb, `unpos_database_${dateTag}.xlsx`);
    onNotice('Excel (.xlsx) ဖိုင် Export လုပ်ပြီးပါပြီ။', 'success');
  };

  const handleImportExcelCsv = async (
    kind: 'products' | 'customers' | 'suppliers' | 'expenses',
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportingExcel(kind);
    try {
      const lowerName = file.name.toLowerCase();
      let workbook: XLSX.WorkBook;
      if (lowerName.endsWith('.csv') || file.type === 'text/csv') {
        const csvText = await file.text();
        workbook = XLSX.read(csvText, { type: 'string' });
      } else {
        const buffer = await file.arrayBuffer();
        workbook = XLSX.read(buffer, { type: 'array' });
      }

      if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
        throw new Error('Excel / CSV ဖိုင်ထဲတွင် Sheet မတွေ့ပါ');
      }

      const preferredSheetMap: Record<typeof kind, string[]> = {
        products: ['products', 'product', 'items'],
        customers: ['customers', 'customer'],
        suppliers: ['suppliers', 'supplier'],
        expenses: ['expenses', 'expense'],
      };
      const preferredNames = preferredSheetMap[kind];
      const matchedSheetName =
        workbook.SheetNames.find((s) => preferredNames.includes(s.trim().toLowerCase())) ||
        workbook.SheetNames[0];

      const sheet = workbook.Sheets[matchedSheetName];
      const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
      if (!Array.isArray(rawRows) || rawRows.length === 0) {
        throw new Error('ဖိုင်ထဲတွင် Import လုပ်ရန် Row Data မရှိပါ');
      }

      const normKey = (k: string) =>
        String(k || '')
          .trim()
          .toLowerCase()
          .replace(/[\s_\-./()]+/g, '');

      const pickVal = (normRow: Record<string, unknown>, aliases: string[]): unknown => {
        for (const a of aliases) {
          const val = normRow[normKey(a)];
          if (val !== undefined && val !== null && String(val).trim() !== '') {
            return val;
          }
        }
        return '';
      };

      const parseNum = (val: unknown): number => {
        if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
        const cleaned = String(val ?? '')
          .replace(/,/g, '')
          .replace(/[^\d.-]/g, '');
        const n = Number(cleaned);
        return Number.isFinite(n) ? n : 0;
      };

      const normalizedRows = rawRows.map((row) => {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(row)) {
          out[normKey(k)] = v;
        }
        return out;
      });

      const firstKeys = new Set(Object.keys(normalizedRows[0] || {}));
      const hasAnyHeader = (aliases: string[]) => aliases.some((a) => firstKeys.has(normKey(a)));

      if (kind === 'products') {
        const nameAliases = ['name', 'productname', 'itemname', 'title', 'အမည်', 'ပစ္စည်းအမည်'];
        if (!hasAnyHeader(nameAliases)) {
          throw new Error('Products Excel Column (Name / အမည်) မပါဝင်ပါ');
        }
        const mapped = normalizedRows.map((r) => ({
          name: String(pickVal(r, nameAliases)).trim(),
          groupName: String(pickVal(r, ['group', 'groupname', 'category', 'အုပ်စု', 'အမျိုးအစား'])).trim(),
          barcode: String(pickVal(r, ['barcode', 'code', 'sku', 'ဘားကုဒ်'])).trim(),
          unit: String(pickVal(r, ['unit', 'unitname', 'ယူနစ်'])).trim() || 'Pc',
          purchasePrice: parseNum(
            pickVal(r, ['purchaseprice', 'buyprice', 'cost', 'costprice', 'ဝယ်ဈေး', 'ဝယ်စျေး'])
          ),
          sellingPrice: parseNum(
            pickVal(r, ['sellingprice', 'sellprice', 'price', 'saleprice', 'ရောင်းဈေး', 'ရောင်းစျေး'])
          ),
          quantity: parseNum(pickVal(r, ['quantity', 'qty', 'stock', 'stockqty', 'လက်ကျန်', 'အရေအတွက်'])),
          alertQuantity: parseNum(pickVal(r, ['alertqty', 'alertquantity', 'minqty', 'lowstock'])),
        }));
        const res = await batchImportProducts(session, mapped);
        if (!res.ok) throw new Error(res.message || 'Products Import မအောင်မြင်ပါ');
        await onRefreshData();
        onNotice(
          `Products ${res.total} ခု Import ပြီးပါပြီ (အသစ် ${res.inserted} · Update ${res.updated})။`,
          'success'
        );
      } else if (kind === 'customers' || kind === 'suppliers') {
        const nameAliases =
          kind === 'customers'
            ? ['name', 'customername', 'fullname', 'အမည်']
            : ['name', 'suppliername', 'fullname', 'အမည်'];
        if (!hasAnyHeader(nameAliases)) {
          throw new Error(
            `${kind === 'customers' ? 'Customers' : 'Suppliers'} Excel Column (Name / အမည်) မပါဝင်ပါ`
          );
        }
        const mapped = normalizedRows.map((r) => ({
          name: String(pickVal(r, nameAliases)).trim(),
          phone: String(pickVal(r, ['phone', 'phoneno', 'mobile', 'tel', 'ဖုန်း', 'ဖုန်းနံပါတ်'])).trim(),
          address: String(pickVal(r, ['address', 'location', 'လိပ်စာ'])).trim(),
          note: String(pickVal(r, ['note', 'remark', 'မှတ်ချက်'])).trim(),
        }));
        const res = await batchImportContacts(session, kind, mapped);
        if (!res.ok) throw new Error(res.message || 'Import မအောင်မြင်ပါ');
        await onRefreshData();
        onNotice(
          `${kind === 'customers' ? 'Customers' : 'Suppliers'} ${res.total} ခု Import ပြီးပါပြီ (အသစ် ${res.inserted} · Update ${res.updated})။`,
          'success'
        );
      } else {
        const titleAliases = ['title', 'description', 'name', 'item', 'အကြောင်းအရာ', 'အမည်'];
        const amountAliases = ['amount', 'total', 'cost', 'price', 'ငွေပမာဏ', 'ပမာဏ'];
        if (!hasAnyHeader(titleAliases) || !hasAnyHeader(amountAliases)) {
          throw new Error('Expenses Excel Column (Title နှင့် Amount) ပါဝင်ရပါမည်');
        }
        const mapped = normalizedRows.map((r) => {
          const rawDate = pickVal(r, ['date', 'datestring', 'createdat', 'နေ့စွဲ']);
          return {
            title: String(pickVal(r, titleAliases)).trim(),
            category: String(pickVal(r, ['category', 'categoryname', 'group', 'ခေါင်းစဉ်', 'အမျိုးအစား'])).trim(),
            amount: parseNum(pickVal(r, amountAliases)),
            paymentMethod: String(pickVal(r, ['paymentmethod', 'payment', 'paymethod', 'ငွေပေးချေမှု'])).trim(),
            dateInput: typeof rawDate === 'number' ? rawDate : String(rawDate || '').trim(),
            note: String(pickVal(r, ['note', 'remark', 'မှတ်ချက်'])).trim(),
          };
        });
        const res = await batchImportExpenses(session, mapped);
        if (!res.ok) throw new Error(res.message || 'Expenses Import မအောင်မြင်ပါ');
        await onRefreshData();
        onNotice(`Expenses ${res.total} ခု Import ပြီးပါပြီ။`, 'success');
      }
    } catch (err: unknown) {
      onNotice(err instanceof Error ? err.message : 'Excel Import မအောင်မြင်ပါ', 'error');
    } finally {
      setImportingExcel(null);
      e.target.value = '';
    }
  };

  const handleJsonBackup = async () => {
    const dump: Record<string, unknown[]> = {};
    const storeKeys = IDB_STORES.filter((st) => st !== 'meta');
    for (const st of storeKeys) {
      dump[st] = await idbGetAll(st);
    }
    const ownerPhone = String(session.adminPhone || session.phoneNo || '').trim();
    const dateTag = dateKeyFromMs().replace(/-/g, '');
    triggerFileDownload(
      `unpos_backup_${dateTag}.json`,
      JSON.stringify(
        {
          app: 'UN_MOBILE_POS',
          version: 2,
          schemaVersion: 1,
          exportedAt: Date.now(),
          account: {
            ownerPhone,
            phoneNo: String(session.phoneNo || '').trim(),
            businessName: String(session.businessName || '').trim(),
          },
          storeKeys,
          stores: dump,
        },
        null,
        2
      ),
      'application/json;charset=utf-8;'
    );
    onNotice('JSON Backup ဖိုင် Download လုပ်ပြီးပါပြီ။', 'success');
  };

  const handleJsonRestore = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as {
        app?: unknown;
        version?: unknown;
        account?: { ownerPhone?: unknown; phoneNo?: unknown; businessName?: unknown };
        stores?: Record<string, unknown>;
        data?: Record<string, unknown>;
      };
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Backup JSON format မမှန်ပါ');
      }
      if (parsed.app !== undefined && parsed.app !== 'UN_MOBILE_POS') {
        throw new Error('ဤဖိုင်သည် UN Mobile Pos Backup ဖိုင် မဟုတ်ပါ');
      }

      const map = parsed.stores || parsed.data;
      if (!map || typeof map !== 'object' || Array.isArray(map)) {
        throw new Error('Backup JSON stores အချက်အလက် မမှန်ပါ');
      }

      const normPhone = (val: unknown) => String(val ?? '').replace(/[\s\-()]/g, '').trim();
      const currentOwner = normPhone(session.adminPhone || session.phoneNo);
      const backupOwner = normPhone(parsed.account?.ownerPhone || parsed.account?.phoneNo);
      if (parsed.account && backupOwner && currentOwner && backupOwner !== currentOwner) {
        throw new Error(
          `ဤ Backup ဖိုင်သည် လက်ရှိအကောင့် (${session.adminPhone || session.phoneNo}) Data နှင့် မတူညီပါ`
        );
      }

      const allowedStores = IDB_STORES.filter((st) => st !== 'meta');
      const mapKeys = Object.keys(map);
      const unknownKeys = mapKeys.filter((k) => !(allowedStores as readonly string[]).includes(k));
      if (unknownKeys.length > 0) {
        throw new Error(`မသက်ဆိုင်သော Data အချက်အလက် (${unknownKeys[0]}) ပါဝင်နေပါသည်`);
      }

      const requiredCoreStores: IdbStoreName[] = [
        'products',
        'orders',
        'expenses',
        'expense_categories',
        'stock_adjustments',
        'groups',
        'units',
        'payments',
        'customers',
        'suppliers',
      ];
      for (const reqStore of requiredCoreStores) {
        if (!Array.isArray(map[reqStore])) {
          throw new Error(`Backup Data ဖွဲ့စည်းပုံ မတူညီပါ (${reqStore} မပါဝင်ပါ)`);
        }
      }

      const isRec = (v: unknown): v is Record<string, unknown> =>
        Boolean(v) && typeof v === 'object' && !Array.isArray(v);

      for (const st of allowedStores) {
        const arr = map[st];
        if (arr === undefined) continue;
        if (!Array.isArray(arr)) {
          throw new Error(`Backup Data (${st}) format မမှန်ပါ`);
        }
        for (const item of arr) {
          if (!isRec(item)) {
            throw new Error(`Backup Data (${st}) record format မမှန်ပါ`);
          }
          if (st === 'products') {
            if (typeof item.productKey !== 'string' || !item.productKey || typeof item.name !== 'string') {
              throw new Error('Products data structure မတူညီပါ');
            }
          } else if (st === 'orders') {
            if (
              typeof item.clientOrderId !== 'string' ||
              !item.clientOrderId ||
              !isRec(item.voucher) ||
              !Array.isArray(item.items)
            ) {
              throw new Error('Orders data structure မတူညီပါ');
            }
          } else if (st === 'expenses') {
            if (
              typeof item.expenseId !== 'string' ||
              !item.expenseId ||
              typeof item.title !== 'string' ||
              typeof item.amount !== 'number'
            ) {
              throw new Error('Expenses data structure မတူညီပါ');
            }
          } else if (st === 'stock_adjustments') {
            if (typeof item.id !== 'string' || !item.id || typeof item.productName !== 'string') {
              throw new Error('Stock adjustments data structure မတူညီပါ');
            }
          } else if (typeof item.id !== 'string' || !item.id || typeof item.name !== 'string') {
            throw new Error(`${st} data structure မတူညီပါ`);
          }
        }
      }

      // Extra safeguard for legacy backups without account metadata when local shop already has products
      if (!backupOwner && products.length > 0) {
        const backupProducts = map.products as Array<{ productKey?: string; name?: string }>;
        if (backupProducts.length > 0) {
          const localKeys = new Set(products.map((p) => p.productKey));
          const localNames = new Set(products.map((p) => p.name.trim().toLowerCase()));
          const hasMatch = backupProducts.some(
            (bp) =>
              (bp.productKey && localKeys.has(bp.productKey)) ||
              (bp.name && localNames.has(bp.name.trim().toLowerCase()))
          );
          if (!hasMatch) {
            throw new Error('Backup Data သည် လက်ရှိဆိုင်၏ Data နှင့် မကိုက်ညီပါ');
          }
        }
      }

      for (const st of allowedStores) {
        const arr = map[st];
        if (Array.isArray(arr)) {
          await idbClear(st as IdbStoreName);
          await idbPutMany(st as IdbStoreName, arr);
        }
      }
      await onRefreshData();
      onNotice('Backup Restore အောင်မြင်ပါသည်။', 'success');
    } catch (err: unknown) {
      onNotice(err instanceof Error ? err.message : 'Restore မအောင်မြင်ပါ', 'error');
    } finally {
      e.target.value = '';
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!oldPass || !newPass) return;
    setSavingPass(true);
    const res = await changeUserPassword(session, oldPass, newPass);
    setSavingPass(false);
    if (res.ok) {
      setOldPass('');
      setNewPass('');
      onNotice(res.message || 'Password ပြောင်းလဲပြီးပါပြီ။', 'success');
    } else {
      onNotice(res.message || 'Password ပြောင်း၍ မရပါ', 'error');
    }
  };

  const sampleOrder = buildSampleReceiptOrder(session);
  const btSupported = isWebBluetoothSupported();
  const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;

  const subTitles: Record<SettingsSubpage, string> = {
    menu: '⚙️ ဆက်တင်များ',
    print_settings: '🖨️ ပရင့်တာ ဆက်တင်များ',
    currency: '💱 ငွေကြေး',
    database: '💾 ဒေတာနှင့် Excel ထုတ် / သွင်း',
    cloud_sync: '🔄 Cloud ဒေတာချိတ်ဆက်မှု',
    server: '🔐 လုံခြုံရေး',
  };

  const menuItems: Array<{
    key: SettingsSubpage;
    icon: string;
    bg: string;
    title: string;
    desc: string;
    hideForCashier?: boolean;
  }> = [
    {
      key: 'print_settings',
      icon: '🖨️',
      bg: 'bg-blue-50 text-blue-700',
      title: 'ပရင့်တာ ဆက်တင်များ',
      desc: `${receiptCfg.paperWidth} • ပရင့်တာချိတ်ဆက်ခြင်းနှင့် ဘောင်ချာဒီဇိုင်း`,
    },
    {
      key: 'currency',
      icon: '💱',
      bg: 'bg-emerald-50 text-emerald-700',
      title: 'ငွေကြေး',
      desc: `လက်ရှိငွေကြေး: ${getCurrencySymbol()} (စိတ်ကြိုက်ပြောင်းလဲနိုင်သည်)`,
      hideForCashier: true,
    },
    {
      key: 'database',
      icon: '💾',
      bg: 'bg-amber-50 text-amber-700',
      title: 'ဒေတာစီမံခန့်ခွဲမှု',
      desc: 'Excel / CSV ထုတ်ခြင်း၊ သွင်းခြင်းနှင့် Backup',
      hideForCashier: true,
    },
    {
      key: 'cloud_sync',
      icon: '🔄',
      bg: 'bg-purple-50 text-purple-700',
      title: 'ဒေတာချိတ်ဆက်မှု (Sync)',
      desc: pendingCount > 0 ? `Sync မလုပ်ရသေးသော Data: ${pendingCount}` : 'Cloud နှင့် Data ချိတ်ဆက်ရန်',
    },
    {
      key: 'server',
      icon: '🔐',
      bg: 'bg-slate-100 text-slate-700',
      title: 'လုံခြုံရေး',
      desc: 'စကားဝှက် (Password) ပြောင်းလဲရန်',
    },
  ];

  const printSectionTitles: Record<PrintSection, string> = {
    list: 'Print Settings',
    add_printer: 'Add Printer',
    print_mode: 'Print Mode',
    choose_template: 'Choose Template',
    header_design: 'Header Design',
    footer_design: 'Footer Design',
    label_text: 'Label Text',
    font_size: 'Font Size',
    paper_spacing: 'Paper Spacing',
    bottom_feed: 'Bottom Feed',
    print_receipt: 'Print Receipt',
    line_spacing: 'Line Spacing',
    print_brightness: 'Print Brightness',
  };

  const effectiveSubpage: SettingsSubpage = subpage === 'menu' ? 'print_settings' : subpage;
  const visibleMenuItems = menuItems.filter((m) => !(isCashier && m.hideForCashier));

  const headerTitle =
    effectiveSubpage === 'print_settings'
      ? printSectionTitles[printSection]
      : subTitles[effectiveSubpage];

  const handleHeaderBack = () => {
    if (effectiveSubpage === 'print_settings' && printSection !== 'list') {
      setPrintSection('list');
      return;
    }
    setPrintSection('list');
    setSubpage('menu');
  };

  return (
    <div className="max-w-6xl mx-auto">
      <div className="md:grid md:grid-cols-12 md:gap-5 md:items-start">
        {/* Left Navigation Sidebar (Mobile: full-screen menu when subpage==='menu', Tablet/Desktop: persistent rail) */}
        <aside
          className={`${
            subpage === 'menu' ? 'block' : 'hidden md:block'
          } md:col-span-4 lg:col-span-3 md:sticky md:top-20 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden`}
        >
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2 bg-slate-50/70">
            <h2 className="font-bold text-base sm:text-lg text-slate-900">⚙️ ဆက်တင်များ</h2>
            <span className="hidden md:inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
              {receiptCfg.paperWidth}
            </span>
          </div>

          <div className="p-3 sm:p-4 space-y-2">
            {visibleMenuItems.map((it) => {
              const isActiveDesktop = effectiveSubpage === it.key;
              return (
                <button
                  key={it.key}
                  type="button"
                  onClick={() => {
                    setSubpage(it.key);
                    if (it.key === 'print_settings') {
                      setPrintSection('list');
                    }
                  }}
                  className={`w-full p-3.5 md:p-3 rounded-2xl border flex items-center justify-between gap-3 text-left transition ${
                    isActiveDesktop
                      ? 'md:border-indigo-500 md:bg-indigo-50/80 md:shadow-2xs border-slate-200 bg-white hover:border-indigo-300'
                      : 'border-slate-200 bg-white hover:border-indigo-300 hover:bg-indigo-50/30'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-xl ${it.bg} flex items-center justify-center text-lg shrink-0`}
                    >
                      {it.icon}
                    </div>
                    <div className="min-w-0">
                      <div
                        className={`font-bold text-sm truncate ${
                          isActiveDesktop ? 'md:text-indigo-900 text-slate-900' : 'text-slate-900'
                        }`}
                      >
                        {it.title}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">{it.desc}</div>
                    </div>
                  </div>
                  <span
                    className={`text-lg font-bold shrink-0 ${
                      isActiveDesktop ? 'md:text-indigo-600 text-slate-400' : 'text-slate-400'
                    }`}
                  >
                    ›
                  </span>
                </button>
              );
            })}
          </div>

          <div className="hidden md:block px-4 py-3 border-t border-slate-100 bg-slate-50/70">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="font-semibold text-slate-500">Thermal Printer</span>
              <span
                className={`font-bold truncate ${
                  btState.connected ? 'text-emerald-700' : 'text-slate-500'
                }`}
              >
                {btState.connected ? `● ${btState.deviceName || 'Connected'}` : '○ Not connected'}
              </span>
            </div>
          </div>
        </aside>

        {/* Right Detail Panel (Mobile: shown when subpage!=='menu', Tablet/Desktop: always visible) */}
        <section
          className={`${
            subpage === 'menu' ? 'hidden md:block' : 'block'
          } md:col-span-8 lg:col-span-9 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden`}
        >
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50/70">
            <div className="flex items-center gap-2.5 min-w-0">
              {subpage !== 'menu' && (
                <button
                  type="button"
                  onClick={handleHeaderBack}
                  className={`${
                    effectiveSubpage === 'print_settings' && printSection !== 'list' ? 'flex' : 'flex md:hidden'
                  } w-9 h-9 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 font-bold text-slate-700 items-center justify-center shrink-0`}
                >
                  ←
                </button>
              )}
              {subpage === 'menu' && effectiveSubpage === 'print_settings' && printSection !== 'list' && (
                <button
                  type="button"
                  onClick={() => setPrintSection('list')}
                  className="hidden md:flex w-9 h-9 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 font-bold text-slate-700 items-center justify-center shrink-0"
                >
                  ←
                </button>
              )}
              <h2 className="font-bold text-base sm:text-lg text-slate-900 truncate">{headerTitle}</h2>
            </div>
            {effectiveSubpage === 'print_settings' ? (
              <span
                className={`text-[11px] font-bold px-2.5 py-1 rounded-full border shrink-0 ${
                  btState.connected
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-slate-100 text-slate-500 border-slate-200'
                }`}
              >
                {btState.connected ? `● ${btState.deviceName || 'Printer'}` : receiptCfg.paperWidth}
              </span>
            ) : (
              <span className="text-xs font-semibold text-slate-500 shrink-0">ဆက်တင်များ</span>
            )}
          </div>

          <div className="p-4 sm:p-6">
            {!isCashier && effectiveSubpage === 'currency' && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const saved = setCurrencySymbol(currencyInput);
                  setCurrencyInput(saved);
                  if (typeof window !== 'undefined' && window.innerWidth < 768) {
                    setSubpage('menu');
                  }
                  onNotice(`Currency ကို "${saved}" သို့ သိမ်းဆည်းပြီးပါပြီ။`, 'success');
                }}
                className="space-y-4 max-w-xl"
              >
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                    ငွေကြေးအမှတ်အသား (Currency — စိတ်ကြိုက်ရေးနိုင်သည်)
                  </label>
                  <input
                    type="text"
                    value={currencyInput}
                    onChange={(e) => setCurrencyInput(e.target.value)}
                    placeholder="ငွေကြေးသင်္ကေတ"
                    className="w-full px-4 py-3 rounded-xl border border-slate-300 bg-white text-base font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {CURRENCY_PRESETS.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setCurrencyInput(p)}
                      className="px-3 py-1.5 rounded-full text-xs font-bold border border-slate-200 bg-slate-50 hover:bg-indigo-50 hover:border-indigo-300 text-slate-700"
                    >
                      {p}
                    </button>
                  ))}
                </div>
                <button
                  type="submit"
                  className="w-full sm:w-auto sm:min-w-[180px] py-3 px-6 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm"
                >
                  Save
                </button>
              </form>
            )}

            {effectiveSubpage === 'print_settings' && (
              <div className="space-y-4">
                {printSection === 'list' && (
                  <div className="grid grid-cols-1 xl:grid-cols-2 gap-2.5 sm:gap-3 bg-[#F5F2FB] -m-4 sm:-m-6 p-4 sm:p-6">
                  {(
                    [
                      {
                        key: 'add_printer',
                        title: 'Add Printer',
                        subtitle: btState.connected
                          ? `Connected: ${btState.deviceName || 'Thermal Printer'}`
                          : btState.deviceName
                            ? `Saved: ${btState.deviceName} (ပြန်ချိတ်နိုင်သည်)`
                            : 'Bluetooth Thermal Printer ချိတ်ဆက်ရန်',
                        iconBg: 'bg-emerald-50 text-emerald-600',
                        icon: <Plus className="w-5 h-5" />,
                        statusDot: btState.connected ? 'connected' : undefined,
                      },
                      {
                        key: 'print_mode',
                        title: 'Print Mode',
                        subtitle:
                          receiptCfg.printerMode === 'image'
                            ? 'Graphic / Image Mode (မြန်မာစာ + Logo)'
                            : receiptCfg.printerMode === 'text'
                              ? 'Fast Text Mode (ESC/POS)'
                              : 'Browser / System Print',
                        iconBg: 'bg-blue-50 text-blue-600',
                        icon: <Printer className="w-5 h-5" />,
                      },
                      {
                        key: 'choose_template',
                        title: 'Choose Template',
                        subtitle: `${receiptCfg.paperWidth} • ${receiptCfg.template === 'template1' ? 'Template 1 (Compact)' : 'Template 2 (Classic Table)'}`,
                        iconBg: 'bg-purple-50 text-purple-600',
                        icon: <Layers className="w-5 h-5" />,
                      },
                      {
                        key: 'header_design',
                        title: 'Header Design',
                        subtitle: `${receiptCfg.headerLineStyles.length} lines • Font & Logo`,
                        iconBg: 'bg-teal-50 text-teal-600',
                        icon: <Type className="w-5 h-5" />,
                      },
                      {
                        key: 'footer_design',
                        title: 'Footer Design',
                        subtitle: `${receiptCfg.footerLineStyles.length} lines • Custom Text & Font`,
                        iconBg: 'bg-amber-50 text-amber-500',
                        icon: <AlignLeft className="w-5 h-5" />,
                      },
                      {
                        key: 'label_text',
                        title: 'Label Text',
                        subtitle: 'အမည်, ဦးရေ, ဈေး, TOTAL စာသားများ ပြင်ရန်',
                        iconBg: 'bg-rose-50 text-rose-500',
                        icon: <Tag className="w-5 h-5" />,
                      },
                      {
                        key: 'font_size',
                        title: 'Font Size',
                        subtitle: `Body Text Size: ${receiptCfg.bodyFontSize} sp`,
                        iconBg: 'bg-indigo-50 text-indigo-600',
                        icon: <Type className="w-5 h-5" />,
                      },
                      {
                        key: 'paper_spacing',
                        title: 'Paper Spacing',
                        subtitle: `Margin / Padding: ${receiptCfg.paperSpacing} px`,
                        iconBg: 'bg-cyan-50 text-cyan-600',
                        icon: <MoveHorizontal className="w-5 h-5" />,
                      },
                      {
                        key: 'bottom_feed',
                        title: 'Bottom Feed',
                        subtitle: `${receiptCfg.bottomFeedLines} lines (စက္ကူအောက်ချန်)`,
                        iconBg: 'bg-lime-50 text-lime-600',
                        icon: <ChevronDown className="w-5 h-5" />,
                      },
                      {
                        key: 'print_receipt',
                        title: 'Print Receipt',
                        subtitle: 'Test Print & Receipt Display Options',
                        iconBg: 'bg-pink-50 text-pink-600',
                        icon: <Receipt className="w-5 h-5" />,
                      },
                      {
                        key: 'line_spacing',
                        title: 'Line Spacing',
                        subtitle: `Line Height: ${receiptCfg.lineSpacing.toFixed(1)}x`,
                        iconBg: 'bg-orange-50 text-orange-500',
                        icon: <List className="w-5 h-5" />,
                      },
                      {
                        key: 'print_brightness',
                        title: `Print Brightness (${
                          receiptCfg.printerMode === 'image'
                            ? 'Print Mode 1'
                            : receiptCfg.printerMode === 'text'
                              ? 'Print Mode 2'
                              : 'Print Mode 3'
                        })`,
                        subtitle: `Density Level: ${receiptCfg.printDensityPercent}%`,
                        iconBg: 'bg-violet-50 text-violet-600',
                        icon: <Sun className="w-5 h-5" />,
                      },
                    ] as const
                  ).map((row) => (
                    <button
                      key={row.key}
                      type="button"
                      onClick={() => setPrintSection(row.key)}
                      className="w-full px-4 py-3.5 rounded-2xl border border-slate-200/80 bg-white hover:border-indigo-300 shadow-2xs flex items-center justify-between gap-3 text-left transition active:scale-[0.995]"
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        <div className={`w-10 h-10 rounded-xl ${row.iconBg} flex items-center justify-center shrink-0`}>
                          {row.icon}
                        </div>
                        <div className="min-w-0">
                          <div className="font-bold text-sm text-slate-900 flex items-center gap-2">
                            <span className="truncate">{row.title}</span>
                            {'statusDot' in row && row.statusDot === 'connected' && (
                              <span className="inline-block w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate mt-0.5">{row.subtitle}</div>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                    </button>
                  ))}

                  {/* Auto Cutter Row with Toggle */}
                  <div className="xl:col-span-2 w-full px-4 py-3.5 rounded-2xl border border-slate-200/80 bg-white shadow-2xs flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                        <Scissors className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="font-bold text-sm text-slate-900">
                          Auto Cutter (စက္ကူ အလိုအလျောက်ဖြတ်)
                        </div>
                        <div className="text-[11px] text-slate-500 leading-snug mt-0.5">
                          Autocutter / Cash Drawer ပါသော Printer များတွင် ဘောက်ချာထုတ်ပြီး အလိုအလျောက်ဖြတ်ရန်
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={receiptCfg.autoCut}
                      onClick={() => {
                        const nextVal = !receiptCfg.autoCut;
                        updateCfg({ autoCut: nextVal });
                        onNotice(
                          nextVal ? 'Auto Cutter ကို ဖွင့်လိုက်ပါပြီ။' : 'Auto Cutter ကို ပိတ်လိုက်ပါပြီ။',
                          'success'
                        );
                      }}
                      className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ${
                        receiptCfg.autoCut ? 'bg-indigo-600' : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-white shadow-sm transition duration-200 ${
                          receiptCfg.autoCut ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                </div>
              )}

              {printSection === 'add_printer' && (
                <div className="space-y-4 text-xs">
                  <div
                    className={`p-4 rounded-2xl border space-y-3.5 ${
                      btState.connected
                        ? 'border-emerald-300 bg-emerald-50/50'
                        : 'border-indigo-200 bg-indigo-50/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-11 h-11 rounded-xl ${
                            btState.connected ? 'bg-emerald-600 text-white' : 'bg-indigo-600 text-white'
                          } flex items-center justify-center shrink-0`}
                        >
                          <Bluetooth className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <div className="font-bold text-sm text-slate-900">Bluetooth Thermal Printer</div>
                          <div
                            className={`text-xs truncate ${
                              btState.connected ? 'text-emerald-700 font-bold' : 'text-slate-500'
                            }`}
                          >
                            {btState.connected
                              ? `● Connected: ${btState.deviceName || 'Thermal Printer'}`
                              : btState.deviceName
                                ? `○ Saved: ${btState.deviceName} (မချိတ်ဆက်ရသေးပါ)`
                                : '○ Bluetooth Printer ချိတ်ဆက်မထားပါ'}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 flex-wrap">
                        {!btState.connected && btState.deviceName && (
                          <button
                            type="button"
                            disabled={btState.connecting}
                            onClick={handleReconnectBt}
                            className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold text-xs flex items-center gap-1"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            ပြန်ချိတ်မည်
                          </button>
                        )}
                        {btState.connected && (
                          <button
                            type="button"
                            onClick={() => {
                              disconnectBluetoothThermalPrinter();
                              onNotice('Bluetooth Printer ဖြုတ်လိုက်ပါပြီ။', 'info');
                            }}
                            className="px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 font-bold text-xs"
                          >
                            ဖြုတ်မည်
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={btState.connecting}
                          onClick={handleConnectBt}
                          className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold text-xs shadow-2xs"
                        >
                          {btState.connecting
                            ? 'ချိတ်ဆက်နေသည်...'
                            : btState.connected
                              ? '🔄 Printer ပြောင်းမည်'
                              : '+ Add Printer'}
                        </button>
                      </div>
                    </div>

                    {!btSupported ? (
                      <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                        Browser တွင် Web Bluetooth မရပါ (Android Chrome / Desktop Chrome / Edge ကို HTTPS
                        ဖြင့်သုံးပါ)။ Browser Print ကိုတော့ ပုံမှန်အတိုင်း သုံးနိုင်ပါသည်။
                      </div>
                    ) : (
                      <div className="text-[11px] text-slate-600">
                        58mm / 80mm Bluetooth Thermal Printer များကို + Add Printer နှိပ်၍ ချိတ်ဆက်နိုင်ပါသည်။ ချိတ်ဆက်ထားသော Printer ကို အခြား Setting များပြင်နေစဉ်အတွင်း မပျောက်ဘဲ ထိန်းသိမ်းပေးထားပါသည်။
                      </div>
                    )}
                  </div>

                  <div className="p-4 rounded-2xl border border-slate-200 bg-white space-y-2.5">
                    <div className="font-bold text-sm text-slate-900">Bluetooth Print Speed (အမြန်နှုန်း)</div>
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          ['fast', '⚡ Fast (အမြန်)'],
                          ['balanced', '⚖️ Balanced'],
                          ['compatible', '🛡️ Safe (အနှေး)'],
                        ] as const
                      ).map(([spKey, spLabel]) => (
                        <button
                          key={spKey}
                          type="button"
                          onClick={() => updateCfg({ printSpeed: spKey })}
                          className={`py-2.5 px-2 rounded-xl border text-xs font-bold transition ${
                            receiptCfg.printSpeed === spKey
                              ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                              : 'bg-white text-slate-700 border-slate-200 hover:border-emerald-300'
                          }`}
                        >
                          {spLabel}
                        </button>
                      ))}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      အမြန်ဆုံးထုတ်ရန် Fast ကိုရွေးပါ။ Printer အဟောင်းများ စာပြတ်သွားပါက Balanced သို့မဟုတ် Safe သို့ ပြောင်းပါ။
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setPrintSection('list');
                      onNotice('Print Setting Updated', 'success');
                    }}
                    className="w-full py-3.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm"
                  >
                    Save &amp; Back
                  </button>
                </div>
              )}

              {printSection === 'print_mode' && (
                <div className="space-y-4 text-xs">
                  <div className="p-4 rounded-2xl border border-slate-200 bg-white space-y-3">
                    <div className="font-bold text-sm text-slate-900">Printer Mode (ထုတ်မည့်ပုံစံ)</div>
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-2.5">
                      {(
                        [
                          ['image', '🖼️ Graphic / Image (Print Mode 1)', 'မြန်မာစာ အမှန် + Logo + Custom Font (BLE Thermal)'],
                          ['text', '⚡ Fast Text (ESC/POS - Print Mode 2)', 'အမြန်ဆုံး စာသားသီးသန့် (<1s) Bluetooth Thermal'],
                          ['browser', '🌐 Browser / System (Print Mode 3)', 'USB / Wi-Fi / System Print Dialog'],
                        ] as const
                      ).map(([modeKey, modeTitle, modeDesc]) => (
                        <button
                          key={modeKey}
                          type="button"
                          onClick={() => updateCfg({ printerMode: modeKey })}
                          className={`p-3.5 rounded-xl border text-left transition ${
                            receiptCfg.printerMode === modeKey
                              ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                              : 'bg-slate-50/80 text-slate-800 border-slate-200 hover:border-indigo-300'
                          }`}
                        >
                          <div className="font-bold text-sm">{modeTitle}</div>
                          <div
                            className={`text-[11px] mt-0.5 ${
                              receiptCfg.printerMode === modeKey ? 'text-indigo-100' : 'text-slate-500'
                            }`}
                          >
                            {modeDesc}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setPrintSection('list');
                      onNotice('Print Setting Updated', 'success');
                    }}
                    className="w-full py-3.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm"
                  >
                    Save &amp; Back
                  </button>
                </div>
              )}

              {printSection === 'choose_template' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                  <div className="lg:col-span-7 space-y-4 text-xs">
                    <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-4">
                      <div>
                        <div className="font-bold text-sm text-slate-800 mb-2">စက္ကူအကျယ် (Paper Size)</div>
                        <div className="grid grid-cols-2 gap-2.5">
                          {(
                            [
                              ['58mm', '58mm (Compact)'],
                              ['80mm', '80mm (Standard)'],
                            ] as const
                          ).map(([sz, lbl]) => (
                            <button
                              key={sz}
                              type="button"
                              onClick={() => updateCfg({ paperWidth: sz })}
                              className={`py-3 px-3 rounded-xl border text-xs font-bold transition ${
                                receiptCfg.paperWidth === sz
                                  ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                                  : 'bg-white text-slate-700 border-slate-200 hover:border-indigo-300'
                              }`}
                            >
                              {lbl}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <div className="font-bold text-sm text-slate-800 mb-2">Receipt Template Design</div>
                        <div className="grid grid-cols-2 gap-2.5">
                          <button
                            type="button"
                            onClick={() => updateCfg({ template: 'template1' })}
                            className={`p-3.5 rounded-xl border text-left transition ${
                              receiptCfg.template === 'template1'
                                ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                                : 'bg-white text-slate-700 border-slate-200 hover:border-indigo-300'
                            }`}
                          >
                            <div className="font-bold text-sm">Template 1</div>
                            <div
                              className={`text-[11px] ${
                                receiptCfg.template === 'template1' ? 'text-indigo-100' : 'text-slate-500'
                              }`}
                            >
                              Compact 2-Line Design
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => updateCfg({ template: 'template2' })}
                            className={`p-3.5 rounded-xl border text-left transition ${
                              receiptCfg.template === 'template2'
                                ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                                : 'bg-white text-slate-700 border-slate-200 hover:border-indigo-300'
                            }`}
                          >
                            <div className="font-bold text-sm">Template 2</div>
                            <div
                              className={`text-[11px] ${
                                receiptCfg.template === 'template2' ? 'text-indigo-100' : 'text-slate-500'
                              }`}
                            >
                              Classic Table Columns
                            </div>
                          </button>
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setPrintSection('list');
                        onNotice('Print Setting Updated', 'success');
                      }}
                      className="w-full py-3.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm"
                    >
                      Save &amp; Back
                    </button>
                  </div>

                  <div className="lg:col-span-5 lg:sticky lg:top-20 rounded-2xl border border-rose-200/70 bg-gradient-to-b from-rose-50/80 via-purple-50/60 to-slate-100 p-4 sm:p-5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-bold text-xs sm:text-sm text-slate-800">👁️ Live Receipt Preview</div>
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-white text-indigo-700 border border-indigo-200">
                        {receiptCfg.paperWidth} • {receiptCfg.template === 'template1' ? 'Template 1' : 'Template 2'}
                      </span>
                    </div>
                    <ReceiptPreviewCard order={sampleOrder} cfg={receiptCfg} showSampleBalance />
                  </div>
                </div>
              )}

              {printSection === 'header_design' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                  <div className="lg:col-span-7 space-y-4 text-xs">
                    {renderLineDesignEditor({
                      target: 'header',
                      title: 'Header Design (အပေါ်ပိုင်း)',
                      lines: receiptCfg.headerLineStyles,
                      selectedIdx: selectedHeaderIdx,
                      onSelectIdx: setSelectedHeaderIdx,
                      onUpdateLines: (next) => updateCfg({ headerLineStyles: next }),
                      minSize: 12,
                      maxSize: 48,
                      defaultNewText: 'စာကြောင်းအသစ်',
                      defaultNewSize: 18,
                      allowEmpty: false,
                      topSlot: (
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[11px] font-semibold text-slate-500 mr-1">Logo:</span>
                          {LOGO_OPTIONS.map((lo) => (
                            <button
                              key={lo.key || 'none'}
                              type="button"
                              onClick={() => updateCfg({ headerLogo: lo.key })}
                              className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold ${
                                receiptCfg.headerLogo === lo.key
                                  ? 'bg-indigo-600 text-white border-indigo-600'
                                  : 'bg-slate-50 text-slate-700 border-slate-200'
                              }`}
                            >
                              {lo.label}
                            </button>
                          ))}
                          <label
                            className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer ${
                              receiptCfg.headerLogo === 'custom'
                                ? 'bg-indigo-600 text-white border-indigo-600'
                                : 'bg-slate-50 text-slate-700 border-slate-200'
                            }`}
                          >
                            📷 Custom
                            <input type="file" accept="image/*" onChange={handleLogoUpload} className="hidden" />
                          </label>
                        </div>
                      ),
                    })}
                    <button
                      type="button"
                      onClick={() => {
                        setPrintSection('list');
                        onNotice('Print Setting Updated', 'success');
                      }}
                      className="w-full py-3.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm"
                    >
                      Save &amp; Back
                    </button>
                  </div>

                  <div className="lg:col-span-5 lg:sticky lg:top-20 rounded-2xl border border-rose-200/70 bg-gradient-to-b from-rose-50/80 via-purple-50/60 to-slate-100 p-4 sm:p-5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-bold text-xs sm:text-sm text-slate-800">👁️ Live Receipt Preview</div>
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-white text-indigo-700 border border-indigo-200">
                        {receiptCfg.paperWidth}
                      </span>
                    </div>
                    <ReceiptPreviewCard order={sampleOrder} cfg={receiptCfg} showSampleBalance />
                  </div>
                </div>
              )}

              {printSection === 'footer_design' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                  <div className="lg:col-span-7 space-y-4 text-xs">
                    {renderLineDesignEditor({
                      target: 'footer',
                      title: 'Footer Design (အောက်ပိုင်း)',
                      lines: receiptCfg.footerLineStyles,
                      selectedIdx: selectedFooterIdx,
                      onSelectIdx: setSelectedFooterIdx,
                      onUpdateLines: (next) => updateCfg({ footerLineStyles: next }),
                      minSize: 10,
                      maxSize: 36,
                      defaultNewText: 'ကျေးဇူးတင်ပါသည်',
                      defaultNewSize: 14,
                      allowEmpty: true,
                    })}
                    <button
                      type="button"
                      onClick={() => {
                        setPrintSection('list');
                        onNotice('Print Setting Updated', 'success');
                      }}
                      className="w-full py-3.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm"
                    >
                      Save &amp; Back
                    </button>
                  </div>

                  <div className="lg:col-span-5 lg:sticky lg:top-20 rounded-2xl border border-rose-200/70 bg-gradient-to-b from-rose-50/80 via-purple-50/60 to-slate-100 p-4 sm:p-5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-bold text-xs sm:text-sm text-slate-800">👁️ Live Receipt Preview</div>
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-white text-indigo-700 border border-indigo-200">
                        {receiptCfg.paperWidth}
                      </span>
                    </div>
                    <ReceiptPreviewCard order={sampleOrder} cfg={receiptCfg} showSampleBalance />
                  </div>
                </div>
              )}

              {printSection === 'label_text' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                  <div className="lg:col-span-7 space-y-4 text-xs">
                    <div className="p-4 rounded-2xl border border-slate-200 bg-white space-y-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="font-bold text-sm text-slate-900">Label Text (စိတ်ကြိုက်ပြင်ဆင်ရန်)</div>
                        <button
                          type="button"
                          onClick={() =>
                            updateCfg({
                              itemLabel: 'အမည်',
                              qtyLabel: 'ဦးရေ',
                              priceLabel: 'ဈေး',
                              amountLabel: 'သင့်ငွေ',
                              subtotalLabel: 'Subtotal',
                              discountLabel: 'Discount',
                              feeLabel: 'Fee',
                              totalLabel: 'TOTAL',
                              paidLabel: 'Paid',
                              changeLabel: 'Change',
                              balanceLabel: 'ကျန်ငွေ',
                            })
                          }
                          className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[11px]"
                        >
                          ↺ Reset Default
                        </button>
                      </div>

                      <div className="space-y-2">
                        <div className="text-[11px] font-bold text-slate-500">ဇယားခေါင်းစဉ် (Item Table)</div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">အမည်</label>
                            <input
                              type="text"
                              value={receiptCfg.itemLabel}
                              onChange={(e) => updateCfg({ itemLabel: e.target.value })}
                              placeholder="အမည်"
                              className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 text-xs sm:text-sm"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">ဦးရေ</label>
                            <input
                              type="text"
                              value={receiptCfg.qtyLabel}
                              onChange={(e) => updateCfg({ qtyLabel: e.target.value })}
                              placeholder="ဦးရေ"
                              className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 text-xs sm:text-sm"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">ဈေး</label>
                            <input
                              type="text"
                              value={receiptCfg.priceLabel}
                              onChange={(e) => updateCfg({ priceLabel: e.target.value })}
                              placeholder="ဈေး"
                              className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 text-xs sm:text-sm"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">သင့်ငွေ</label>
                            <input
                              type="text"
                              value={receiptCfg.amountLabel}
                              onChange={(e) => updateCfg({ amountLabel: e.target.value })}
                              placeholder="သင့်ငွေ"
                              className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 text-xs sm:text-sm"
                            />
                          </div>
                        </div>
                      </div>

                      <div className="space-y-2 pt-1 border-t border-slate-100">
                        <div className="text-[11px] font-bold text-slate-500">ငွေစာရင်းခေါင်းစဉ် (Summary &amp; Payment)</div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Subtotal</label>
                            <input
                              type="text"
                              value={receiptCfg.subtotalLabel}
                              onChange={(e) => updateCfg({ subtotalLabel: e.target.value })}
                              placeholder="Subtotal"
                              className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 text-xs sm:text-sm"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Discount</label>
                            <input
                              type="text"
                              value={receiptCfg.discountLabel}
                              onChange={(e) => updateCfg({ discountLabel: e.target.value })}
                              placeholder="Discount"
                              className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 text-xs sm:text-sm"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Fee</label>
                            <input
                              type="text"
                              value={receiptCfg.feeLabel}
                              onChange={(e) => updateCfg({ feeLabel: e.target.value })}
                              placeholder="Fee"
                              className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 text-xs sm:text-sm"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Total</label>
                            <input
                              type="text"
                              value={receiptCfg.totalLabel}
                              onChange={(e) => updateCfg({ totalLabel: e.target.value })}
                              placeholder="TOTAL"
                              className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 text-xs sm:text-sm"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Paid</label>
                            <input
                              type="text"
                              value={receiptCfg.paidLabel}
                              onChange={(e) => updateCfg({ paidLabel: e.target.value })}
                              placeholder="Paid"
                              className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 text-xs sm:text-sm"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Change</label>
                            <input
                              type="text"
                              value={receiptCfg.changeLabel}
                              onChange={(e) => updateCfg({ changeLabel: e.target.value })}
                              placeholder="Change"
                              className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 text-xs sm:text-sm"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">ကျန်ငွေ (Balance)</label>
                            <input
                              type="text"
                              value={receiptCfg.balanceLabel}
                              onChange={(e) => updateCfg({ balanceLabel: e.target.value })}
                              placeholder="ကျန်ငွေ"
                              className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 text-xs sm:text-sm"
                            />
                          </div>
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setPrintSection('list');
                        onNotice('Print Setting Updated', 'success');
                      }}
                      className="w-full py-3.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm"
                    >
                      Save &amp; Back
                    </button>
                  </div>

                  <div className="lg:col-span-5 lg:sticky lg:top-20 rounded-2xl border border-rose-200/70 bg-gradient-to-b from-rose-50/80 via-purple-50/60 to-slate-100 p-4 sm:p-5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-bold text-xs sm:text-sm text-slate-800">👁️ Live Receipt Preview</div>
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-white text-indigo-700 border border-indigo-200">
                        {receiptCfg.paperWidth}
                      </span>
                    </div>
                    <ReceiptPreviewCard order={sampleOrder} cfg={receiptCfg} showSampleBalance />
                  </div>
                </div>
              )}

              {printSection === 'font_size' && (
                <div className="-m-4 sm:-m-6 overflow-hidden lg:grid lg:grid-cols-12">
                  <div className="lg:col-span-5 lg:order-2 bg-[#F5F2FB] p-5 sm:p-7 flex items-center justify-center">
                    <div className="receipt-paper-surface w-full max-w-[270px] bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3 text-slate-900">
                      <div className="text-center text-[11px] font-mono tracking-wider text-slate-400">
                        --- RECEIPT PREVIEW ---
                      </div>
                      <div
                        className="space-y-2.5 tabular-nums"
                        style={{ fontSize: `${Math.round(receiptCfg.bodyFontSize * 0.85)}px`, lineHeight: receiptCfg.lineSpacing }}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <span className="font-medium text-slate-800">Coffee (Ice)</span>
                          <span className="text-right font-semibold text-slate-900">1 x 1,500 Ks</span>
                        </div>
                        <div className="flex items-start justify-between gap-3">
                          <span className="font-medium text-slate-800">French Fries</span>
                          <span className="text-right font-semibold text-slate-900">2 x 2,000 Ks</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="lg:col-span-7 lg:order-1 p-5 sm:p-6 bg-white space-y-5 flex flex-col justify-center">
                    <div className="space-y-1.5">
                      <h3 className="font-bold text-base text-slate-900">Receipt Font Size</h3>
                      <p className="text-xs text-slate-500 leading-relaxed">
                        Adjust the size of items and prices printed on the receipt. This seekbar changes the general receipt body text size.
                      </p>
                    </div>

                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between text-xs sm:text-sm font-bold">
                        <span className="text-slate-700">Body Text Size</span>
                        <span className="text-indigo-700 tabular-nums">{receiptCfg.bodyFontSize} sp</span>
                      </div>
                      <input
                        type="range"
                        min={12}
                        max={30}
                        step={1}
                        value={receiptCfg.bodyFontSize}
                        onChange={(e) => updateCfg({ bodyFontSize: Number(e.target.value) || 18 })}
                        className="w-full accent-indigo-600"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setPrintSection('list');
                        onNotice('Print Setting Updated', 'success');
                      }}
                      className="w-full py-3.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm shadow-sm"
                    >
                      Save &amp; Back
                    </button>
                  </div>
                </div>
              )}

              {printSection === 'paper_spacing' && (
                <div className="-m-4 sm:-m-6 overflow-hidden lg:grid lg:grid-cols-12">
                  <div className="lg:col-span-5 lg:order-2 bg-[#F5F2FB] p-5 sm:p-7 flex items-center justify-center">
                    <div className="receipt-paper-surface w-full max-w-[270px] bg-white rounded-2xl border border-slate-200 shadow-sm text-slate-900 overflow-hidden">
                      <div
                        className="border-2 border-dashed border-indigo-200 m-1 rounded-xl space-y-2 text-xs tabular-nums transition-all"
                        style={{ padding: `${receiptCfg.paperSpacing}px` }}
                      >
                        <div className="text-center text-[10px] font-mono text-slate-400">
                          --- RECEIPT PREVIEW ---
                        </div>
                        <div className="flex justify-between">
                          <span>Coffee (Ice)</span>
                          <b>1,500 Ks</b>
                        </div>
                        <div className="flex justify-between">
                          <span>French Fries</span>
                          <b>4,000 Ks</b>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="lg:col-span-7 lg:order-1 p-5 sm:p-6 bg-white space-y-5 flex flex-col justify-center">
                    <div className="space-y-1.5">
                      <h3 className="font-bold text-base text-slate-900">Paper Margin &amp; Spacing</h3>
                      <p className="text-xs text-slate-500 leading-relaxed">
                        Adjust left, right, and top paper spacing around your receipt content for clean alignment on 58mm or 80mm thermal paper.
                      </p>
                    </div>

                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between text-xs sm:text-sm font-bold">
                        <span className="text-slate-700">Paper Margin Spacing</span>
                        <span className="text-indigo-700 tabular-nums">{receiptCfg.paperSpacing} px</span>
                      </div>
                      <input
                        type="range"
                        min={4}
                        max={32}
                        step={1}
                        value={receiptCfg.paperSpacing}
                        onChange={(e) => updateCfg({ paperSpacing: Number(e.target.value) || 12 })}
                        className="w-full accent-indigo-600"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setPrintSection('list');
                        onNotice('Print Setting Updated', 'success');
                      }}
                      className="w-full py-3.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm shadow-sm"
                    >
                      Save &amp; Back
                    </button>
                  </div>
                </div>
              )}

              {printSection === 'bottom_feed' && (
                <div className="-m-4 sm:-m-6 overflow-hidden lg:grid lg:grid-cols-12">
                  <div className="lg:col-span-5 lg:order-2 bg-[#F5F2FB] p-5 sm:p-7 flex items-center justify-center">
                    <div className="receipt-paper-surface w-full max-w-[270px] bg-white rounded-2xl border border-slate-200 shadow-sm p-4 text-slate-900">
                      <div className="text-center text-[10px] font-mono text-slate-400 mb-2">
                        --- RECEIPT END ---
                      </div>
                      <div className="flex justify-between text-xs font-bold border-b border-dashed border-slate-300 pb-2">
                        <span>TOTAL</span>
                        <span>5,500 Ks</span>
                      </div>
                      <div
                        className="flex items-end justify-center border-b-2 border-dashed border-emerald-400 text-[10px] font-mono text-emerald-700 transition-all"
                        style={{ height: `${receiptCfg.bottomFeedLines * 12}px` }}
                      >
                        ✂️ Cut / Tear ({receiptCfg.bottomFeedLines} lines)
                      </div>
                    </div>
                  </div>

                  <div className="lg:col-span-7 lg:order-1 p-5 sm:p-6 bg-white space-y-5 flex flex-col justify-center">
                    <div className="space-y-1.5">
                      <h3 className="font-bold text-base text-slate-900">Bottom Paper Feed</h3>
                      <p className="text-xs text-slate-500 leading-relaxed">
                        Set how many blank lines the printer advances at the bottom of each receipt so the text clears the cutter or tear bar.
                      </p>
                    </div>

                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between text-xs sm:text-sm font-bold">
                        <span className="text-slate-700">Bottom Feed Lines</span>
                        <span className="text-indigo-700 tabular-nums">{receiptCfg.bottomFeedLines} lines</span>
                      </div>
                      <input
                        type="range"
                        min={1}
                        max={10}
                        step={1}
                        value={receiptCfg.bottomFeedLines}
                        onChange={(e) => updateCfg({ bottomFeedLines: Number(e.target.value) || 3 })}
                        className="w-full accent-indigo-600"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setPrintSection('list');
                        onNotice('Print Setting Updated', 'success');
                      }}
                      className="w-full py-3.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm shadow-sm"
                    >
                      Save &amp; Back
                    </button>
                  </div>
                </div>
              )}

              {printSection === 'line_spacing' && (
                <div className="-m-4 sm:-m-6 overflow-hidden lg:grid lg:grid-cols-12">
                  <div className="lg:col-span-5 lg:order-2 bg-[#F5F2FB] p-5 sm:p-7 flex items-center justify-center">
                    <div className="receipt-paper-surface w-full max-w-[270px] bg-white rounded-2xl border border-slate-200 shadow-sm p-4 text-slate-900">
                      <div className="text-center text-[10px] font-mono text-slate-400 mb-2">
                        --- RECEIPT PREVIEW ---
                      </div>
                      <div
                        className="text-xs tabular-nums"
                        style={{ lineHeight: receiptCfg.lineSpacing }}
                      >
                        <div className="flex justify-between">
                          <span>Coffee (Ice)</span>
                          <b>1 x 1,500 Ks</b>
                        </div>
                        <div className="flex justify-between">
                          <span>French Fries</span>
                          <b>2 x 2,000 Ks</b>
                        </div>
                        <div className="flex justify-between">
                          <span>Green Tea</span>
                          <b>1 x 1,000 Ks</b>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="lg:col-span-7 lg:order-1 p-5 sm:p-6 bg-white space-y-5 flex flex-col justify-center">
                    <div className="space-y-1.5">
                      <h3 className="font-bold text-base text-slate-900">Receipt Line Spacing</h3>
                      <p className="text-xs text-slate-500 leading-relaxed">
                        Adjust vertical spacing between receipt lines and item rows for cleaner thermal printout readability.
                      </p>
                    </div>

                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between text-xs sm:text-sm font-bold">
                        <span className="text-slate-700">Line Spacing</span>
                        <span className="text-indigo-700 tabular-nums">{receiptCfg.lineSpacing.toFixed(1)}x</span>
                      </div>
                      <input
                        type="range"
                        min={1.0}
                        max={2.0}
                        step={0.1}
                        value={receiptCfg.lineSpacing}
                        onChange={(e) => updateCfg({ lineSpacing: Number(e.target.value) || 1.3 })}
                        className="w-full accent-indigo-600"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setPrintSection('list');
                        onNotice('Print Setting Updated', 'success');
                      }}
                      className="w-full py-3.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm shadow-sm"
                    >
                      Save &amp; Back
                    </button>
                  </div>
                </div>
              )}

              {printSection === 'print_brightness' && (
                <div className="-m-4 sm:-m-6 overflow-hidden lg:grid lg:grid-cols-12">
                  <div className="lg:col-span-5 lg:order-2 bg-[#F5F2FB] p-5 sm:p-7 flex items-center justify-center">
                    <div className="receipt-paper-surface w-full max-w-[270px] bg-white rounded-2xl border border-slate-200 shadow-sm px-5 py-7 text-center space-y-3">
                      <div
                        className="font-bold tracking-wide text-sm uppercase transition-opacity"
                        style={{
                          color: '#0f172a',
                          opacity: Math.min(1, Math.max(0.22, receiptCfg.printDensityPercent / 100 + 0.15)),
                          fontWeight: receiptCfg.printDensityPercent >= 70 ? 800 : 600,
                        }}
                      >
                        PRINT PREVIEW
                      </div>
                      <div
                        className="text-xs leading-relaxed transition-opacity"
                        style={{
                          color: '#0f172a',
                          opacity: Math.min(1, Math.max(0.2, receiptCfg.printDensityPercent / 100)),
                          fontWeight: receiptCfg.printDensityPercent >= 75 ? 600 : 400,
                        }}
                      >
                        Testing Print density levels. This text simulates printing brightness.
                      </div>
                    </div>
                  </div>

                  <div className="lg:col-span-7 lg:order-1 p-5 sm:p-6 bg-white space-y-5 flex flex-col justify-center">
                    <div className="space-y-1.5">
                      <h3 className="font-bold text-base text-slate-900">Print Brightness / Density</h3>
                      <p className="text-xs text-slate-500 leading-relaxed">
                        Increase or decrease printhead ink density levels for deeper black prints on various thermal paper types.
                      </p>
                    </div>

                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between text-xs sm:text-sm font-bold">
                        <span className="text-slate-700">Density Level</span>
                        <span className="text-indigo-700 tabular-nums">{receiptCfg.printDensityPercent}%</span>
                      </div>
                      <input
                        type="range"
                        min={10}
                        max={100}
                        step={5}
                        value={receiptCfg.printDensityPercent}
                        onChange={(e) => updateCfg({ printDensityPercent: Number(e.target.value) || 50 })}
                        className="w-full accent-indigo-600"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setPrintSection('list');
                        onNotice('Print Setting Updated', 'success');
                      }}
                      className="w-full py-3.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm shadow-sm"
                    >
                      Save Density
                    </button>
                  </div>
                </div>
              )}

              {printSection === 'print_receipt' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start text-xs">
                  <div className="lg:col-span-7 space-y-4">
                    <div className="p-4 rounded-2xl border border-slate-200 bg-white space-y-3">
                      <div className="font-bold text-sm text-slate-900">Display Options (ပြသမည့်အချက်များ)</div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <label className="flex items-center gap-2 font-semibold text-slate-700 cursor-pointer p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                          <input
                            type="checkbox"
                            checked={receiptCfg.showDiscount}
                            onChange={(e) => updateCfg({ showDiscount: e.target.checked })}
                            className="rounded accent-indigo-600"
                          />
                          <span>Discount ပြ</span>
                        </label>
                        <label className="flex items-center gap-2 font-semibold text-slate-700 cursor-pointer p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                          <input
                            type="checkbox"
                            checked={receiptCfg.showFee}
                            onChange={(e) => updateCfg({ showFee: e.target.checked })}
                            className="rounded accent-indigo-600"
                          />
                          <span>Fee ပြ</span>
                        </label>
                        <label className="flex items-center gap-2 font-semibold text-slate-700 cursor-pointer p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                          <input
                            type="checkbox"
                            checked={receiptCfg.showReceiptNo}
                            onChange={(e) => updateCfg({ showReceiptNo: e.target.checked })}
                            className="rounded accent-indigo-600"
                          />
                          <span>Receipt No ပြ</span>
                        </label>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          printReceiptSmart(sampleOrder, {
                            session,
                            onNotice: (m, err) => onNotice(m, err ? 'error' : 'success'),
                          })
                        }
                        className="flex-1 py-3.5 px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm"
                      >
                        🖨️ Test Print
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          printReceiptSmart(sampleOrder, {
                            forceBrowser: true,
                            session,
                            onNotice: (m, err) => onNotice(m, err ? 'error' : 'success'),
                          })
                        }
                        className="py-3.5 px-4 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-sm"
                      >
                        🌐 Browser Print
                      </button>
                    </div>
                  </div>

                  <div className="lg:col-span-5 lg:sticky lg:top-20 rounded-2xl border border-rose-200/70 bg-gradient-to-b from-rose-50/80 via-purple-50/60 to-slate-100 p-4 sm:p-5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-bold text-xs sm:text-sm text-slate-800">👁️ Live Receipt Preview</div>
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-white text-indigo-700 border border-indigo-200">
                        {receiptCfg.paperWidth} • {receiptCfg.printerMode.toUpperCase()}
                      </span>
                    </div>
                    <ReceiptPreviewCard order={sampleOrder} cfg={receiptCfg} showSampleBalance />
                  </div>
                </div>
              )}
            </div>
          )}

          {!isCashier && effectiveSubpage === 'database' && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                <h4 className="font-bold text-sm text-slate-900">📊 Excel / CSV Export</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {(
                    [
                      ['products', `📦 Export Products CSV (${products.length})`],
                      ['customers', `👥 Export Customers CSV (${customers.length})`],
                      ['suppliers', `🚚 Export Suppliers CSV (${suppliers.length})`],
                      ['vouchers', `🧾 Export Sales CSV`],
                      ['purchases', `🛍️ Export Purchases CSV`],
                      ['expenses', `💸 Export Expenses CSV (${expenses.length})`],
                    ] as const
                  ).map(([kind, label]) => (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => handleExportCsv(kind)}
                      className="px-3.5 py-2.5 rounded-xl bg-white hover:bg-emerald-50 border border-slate-200 hover:border-emerald-300 text-xs font-bold text-slate-800 text-left"
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleExportAllCsvs}
                    className="py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                  >
                    Export All CSV Files
                  </button>
                  <button
                    type="button"
                    onClick={handleExportAllXlsx}
                    className="py-2.5 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold"
                  >
                    📊 Export All Excel (.xlsx)
                  </button>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h4 className="font-bold text-sm text-slate-900">📥 Excel / CSV Import (.xlsx, .xls, .csv)</h4>
                  {importingExcel && (
                    <span className="text-[11px] font-bold text-indigo-700">Importing {importingExcel}...</span>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {(
                    [
                      ['products', '📦 Import Products (.xlsx / .csv)', 'Name, Group, Barcode, Unit, PurchasePrice, SellingPrice, Quantity'],
                      ['customers', '👥 Import Customers (.xlsx / .csv)', 'Name, Phone, Address, Note'],
                      ['suppliers', '🚚 Import Suppliers (.xlsx / .csv)', 'Name, Phone, Address, Note'],
                      ['expenses', '💸 Import Expenses (.xlsx / .csv)', 'Title, Category, Amount, PaymentMethod, Date, Note'],
                    ] as const
                  ).map(([kind, label, colsHint]) => {
                    const disabled = importingExcel !== null;
                    return (
                      <label
                        key={kind}
                        title={colsHint}
                        className={`px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-800 text-left transition ${
                          disabled
                            ? 'opacity-50 cursor-not-allowed'
                            : 'hover:bg-indigo-50 hover:border-indigo-300 cursor-pointer'
                        }`}
                      >
                        <div>{label}</div>
                        <div className="text-[10px] font-normal text-slate-500 mt-0.5 truncate">{colsHint}</div>
                        <input
                          type="file"
                          disabled={disabled}
                          accept=".xlsx,.xls,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
                          onChange={(e) => handleImportExcelCsv(kind, e)}
                          className="hidden"
                        />
                      </label>
                    );
                  })}
                </div>
                <div className="text-[11px] text-slate-500">
                  Export ထုတ်ထားသော Excel (.xlsx) သို့မဟုတ် CSV ဖိုင်များကို ပြင်ဆင်ပြီး ပြန်လည် Import လုပ်နိုင်ပါသည်။
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
                <h4 className="font-bold text-sm text-slate-900">💾 Backup &amp; Restore (.json)</h4>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleJsonBackup}
                    className="flex-1 py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold"
                  >
                    ⬇️ Download Backup JSON
                  </button>
                  <label className="flex-1 py-2.5 px-4 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 text-xs font-bold text-center cursor-pointer">
                    ⬆️ Restore Backup JSON
                    <input type="file" accept=".json,application/json" onChange={handleJsonRestore} className="hidden" />
                  </label>
                </div>
                <div className="text-[11px] text-slate-500">
                  လက်ရှိအကောင့် Data နှင့် Schema ကိုက်ညီသော Backup JSON ဖိုင်သာ Restore လုပ်ခွင့်ရှိပါသည်။
                </div>
                <div className="text-[11px] text-slate-400 tabular-nums">
                  Stock Adjustments: {stockAdjustments.length} records
                </div>
              </div>
            </div>
          )}

          {effectiveSubpage === 'cloud_sync' && (
            <div className="space-y-4 max-w-xl">
              <div className="p-4 rounded-2xl bg-purple-50/70 border border-purple-200 space-y-2 text-xs tabular-nums">
                <div className="flex justify-between">
                  <span className="text-slate-600">Connection Status:</span>
                  <b className={isOnline ? 'text-emerald-700' : 'text-amber-700'}>
                    {isOnline ? '● Online' : '○ Offline'}
                  </b>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Pending Upload Queue:</span>
                  <b>{pendingCount} ခု</b>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Products / Vouchers / Expenses:</span>
                  <b>
                    {products.length} / {orders.length} / {expenses.length}
                  </b>
                </div>
              </div>
              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={onSyncNow}
                  className="flex-1 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm"
                >
                  🔄 Sync Pending Data
                </button>
                <button
                  type="button"
                  onClick={onPullCloud}
                  className="flex-1 py-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-sm"
                >
                  ⬇️ Pull Latest Data
                </button>
              </div>
            </div>
          )}

          {effectiveSubpage === 'server' && (
            <div className="space-y-5 max-w-lg">
              <div className="space-y-3">
                <h4 className="font-bold text-sm text-slate-900">စကားဝှက် ပြောင်းလဲရန် (Change Password)</h4>
                <form onSubmit={handleChangePassword} className="space-y-2.5 text-xs">
                  <input
                    type="password"
                    required
                    value={oldPass}
                    onChange={(e) => setOldPass(e.target.value)}
                    placeholder="လက်ရှိ Password"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                  />
                  <input
                    type="password"
                    required
                    minLength={4}
                    value={newPass}
                    onChange={(e) => setNewPass(e.target.value)}
                    placeholder="Password အသစ်"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                  />
                  <button
                    type="submit"
                    disabled={savingPass}
                    className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold text-sm"
                  >
                    {savingPass ? 'ပြောင်းနေသည်...' : 'Password ပြောင်းမည်'}
                  </button>
                </form>
              </div>
            </div>
          )}
          </div>
        </section>
      </div>
    </div>
  );
};
