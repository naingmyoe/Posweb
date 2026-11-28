export type UserRole = 'ADMIN' | 'MANAGER' | 'CASHIER';

export type PageKey =
  | 'dashboard'
  | 'pos'
  | 'sales_list'
  | 'purchase_pos'
  | 'purchase_list'
  | 'customer_debt'
  | 'supplier_debt'
  | 'expenses'
  | 'expense_categories'
  | 'products'
  | 'groups'
  | 'units'
  | 'payments'
  | 'customers'
  | 'suppliers'
  | 'branches'
  | 'stock_balance'
  | 'stock_purchase_value'
  | 'stock_selling_value'
  | 'stock_adjustment_history'
  | 'sales_summary'
  | 'sales_calendar'
  | 'sales_monthly'
  | 'purchase_monthly'
  | 'sales_by_product'
  | 'sales_by_customer'
  | 'profit_loss'
  | 'accounts'
  | 'settings'
  | 'profile'
  | 'receipt_detail';

export type SettingsSubpage =
  | 'menu'
  | 'print_settings'
  | 'currency'
  | 'database'
  | 'cloud_sync'
  | 'server';

export interface UserSession {
  authToken: string;
  phoneNo: string;
  username: string;
  businessName: string;
  businessType: string;
  address: string;
  role: UserRole;
  status: string;
  joinCode: string;
  adminPhone: string;
  expiresAt: number;
  daysLeft: number;
  maxDevices: number;
  deviceId: string;
  updatedAt?: number;
}

export interface UnitTier {
  unitName: string;
  conversionFactor: number;
  purchasePrice: number;
  sellingPrice: number;
}

export interface UnitOption {
  unitName: string;
  conversionFactor: number;
  sellingPrice: number;
  purchasePrice: number;
}

export interface Product {
  productKey: string;
  id: number;
  product_id?: number;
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
  updatedAt?: number;
}

export interface MasterItem {
  id: string;
  numericId?: number;
  name: string;
  phone?: string;
  address?: string;
  note?: string;
  createdAt?: number;
  syncStatus: 'pending' | 'synced';
  updatedAt?: number;
}

export interface ExpenseCategory {
  id: string;
  name: string;
  iconName: string;
  syncStatus: 'pending' | 'synced';
  updatedAt?: number;
}

export interface CartItem {
  productId: number;
  productName: string;
  barcode?: string;
  unitName: string;
  conversionFactor: number;
  quantity: number;
  purchasePrice: number;
  sellingPrice: number;
  lineTotal: number;
}

export interface VoucherItemRecord {
  productId: number;
  productName: string;
  quantity: number;
  purchasePrice: number;
  sellingPrice: number;
  lineTotal: number;
  unitName: string;
  conversionFactor: number;
}

export interface VoucherData {
  id?: number | null;
  receiptNo: string;
  timestamp: number;
  cashierName: string;
  totalAmount: number;
  totalItems: number;
  customerName: string;
  paymentMethod: string;
  isCompleted: boolean;
  isPurchase: boolean;
  isDeleted: boolean;
  paidAmount: number;
  changeAmount: number;
  balanceAmount: number;
  discount: number;
  fee: number;
  note: string;
}

export interface OrderRecord {
  clientOrderId: string;
  syncStatus: 'pending' | 'synced';
  createdAt: number;
  voucher: VoucherData;
  items: VoucherItemRecord[];
  branchName?: string;
  branchPhone?: string;
}

export interface ExpenseRecord {
  expenseId: string;
  title: string;
  category: string;
  amount: number;
  paymentMethod: string;
  note: string;
  cashierName?: string;
  createdAt: number;
  dateString: string;
  timeString: string;
  syncStatus: 'pending' | 'synced';
}

export interface StockAdjustment {
  id: string;
  productId: number;
  productName: string;
  adjustmentType: 'STOCK_IN' | 'STOCK_OUT';
  reasonTitle: string;
  description: string;
  quantity: number;
  beforeQuantity: number;
  afterQuantity: number;
  timestamp: number;
  adjustedBy: string;
  syncStatus: 'pending' | 'synced';
}

export interface StaffAccount {
  phoneNo: string;
  username: string;
  businessName?: string;
  businessType?: string;
  address?: string;
  role: UserRole;
  status: string;
  joinCode?: string;
  adminPhone?: string;
  cashiersCount?: number;
  productsCount?: number;
  vouchersCount?: number;
  salesTotal?: number;
  lastLoginAt?: number;
}

export type ReceiptFontDesign =
  | 'default'
  | 'sans'
  | 'noto_sans_mm'
  | 'noto_serif_mm'
  | 'padauk'
  | 'serif'
  | 'mono'
  | 'rounded';

export interface ReceiptLineStyle {
  text: string;
  fontDesign: ReceiptFontDesign;
  fontSize: number;
  bold: boolean;
  italic?: boolean;
  underline?: boolean;
  align: 'left' | 'center' | 'right';
}

export interface ReceiptSettings {
  paperWidth: '58mm' | '80mm';
  template: 'template1' | 'template2';
  headerLines: string[];
  headerLineStyles: ReceiptLineStyle[];
  headerAlign: 'left' | 'center' | 'right';
  headerBold: boolean;
  headerItalic: boolean;
  headerUnderline: boolean;
  headerFontDesign: ReceiptFontDesign;
  headerFontSize: number;
  headerLogo: '' | 'store' | 'food' | 'coffee' | 'custom';
  headerLogoDataUrl: string;
  footerLines: string[];
  footerLineStyles: ReceiptLineStyle[];
  footerAlign: 'left' | 'center' | 'right';
  footerBold: boolean;
  footerItalic: boolean;
  footerUnderline: boolean;
  footerFontDesign: ReceiptFontDesign;
  footerFontSize: number;
  showDiscount: boolean;
  showFee: boolean;
  showReceiptNo: boolean;
  autoCut: boolean;
  bottomFeedLines: number;
  printDarkness: number;
  printDensityPercent: number;
  bodyFontSize: number;
  paperSpacing: number;
  lineSpacing: number;
  printerMode: 'image' | 'text' | 'browser';
  printSpeed: 'fast' | 'balanced' | 'compatible';
  itemLabel: string;
  qtyLabel: string;
  priceLabel: string;
  amountLabel: string;
  subtotalLabel: string;
  discountLabel: string;
  feeLabel: string;
  totalLabel: string;
  paidLabel: string;
  changeLabel: string;
  balanceLabel: string;
}

export interface ThermalPrinterState {
  connected: boolean;
  connecting: boolean;
  printing: boolean;
  deviceName: string;
  deviceId: string;
  lastError: string;
}

export interface NoticeState {
  id: number;
  type: 'info' | 'success' | 'warning' | 'error';
  message: string;
}

export interface ConfirmModalState {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  destructive?: boolean;
  onConfirm: () => void | Promise<void>;
}

export interface BranchSummary {
  phoneNo: string;
  username: string;
  businessName: string;
  branchName: string;
  businessType?: string;
  address?: string;
  status: string;
  joinCode?: string;
  lastLoginAt?: number;
  cashiersCount: number;
  productsCount: number;
  stockQty: number;
  stockPurchaseValue: number;
  stockSellingValue: number;
  vouchersCount: number;
  purchasesCount: number;
  salesTotal: number;
  purchasesTotal: number;
  expensesTotal: number;
  receivableTotal: number;
  payableTotal: number;
}

export interface BranchVoucherRaw {
  receiptNo: string;
  timestamp: number;
  cashierName: string;
  totalAmount: number;
  totalItems: number;
  customerName: string;
  paymentMethod: string;
  isCompleted: boolean;
  isPurchase: boolean;
  paidAmount: number;
  changeAmount: number;
  balanceAmount: number;
  discount: number;
  fee: number;
  note: string;
  branchPhone: string;
  branchName: string;
  items: VoucherItemRecord[];
}

export interface BranchExpenseRaw {
  branchPhone: string;
  branchName: string;
  categoryName: string;
  description: string;
  amount: number;
  paymentMethod: string;
  note: string;
  timestamp: number;
  dateString: string;
  timeString: string;
}

export interface BranchStockAdjustmentRaw {
  branchPhone: string;
  branchName: string;
  productId: number;
  productName: string;
  adjustmentType: string;
  reasonTitle: string;
  description: string;
  quantity: number;
  beforeQuantity: number;
  afterQuantity: number;
  timestamp: number;
  adjustedBy: string;
}

export interface BranchAnalyticsPayload {
  selectedTarget: string;
  branches: BranchSummary[];
  products: Array<Product & { branchPhone?: string; branchName?: string }>;
  vouchers: BranchVoucherRaw[];
  expenses: BranchExpenseRaw[];
  customers: Array<{ branchPhone: string; branchName: string; id: number; name: string; phone: string; address: string; note: string }>;
  suppliers: Array<{ branchPhone: string; branchName: string; id: number; name: string; phone: string; address: string; note: string }>;
  payments: Array<{ branchPhone: string; branchName: string; method: string; amount: number; date: number }>;
  stockAdjustments: BranchStockAdjustmentRaw[];
  cashiers: Array<{ phoneNo: string; username: string; status: string; joinCode: string; branchPhone: string; branchName: string }>;
}

export type MasterStoreName =
  | 'groups'
  | 'units'
  | 'payments'
  | 'customers'
  | 'suppliers'
  | 'branches';
