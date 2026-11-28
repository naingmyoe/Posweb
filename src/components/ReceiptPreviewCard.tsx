import React from 'react';
import { formatDateTimeDisplay } from '../lib/format';
import {
  getPrintableFooterLines,
  getPrintableHeaderLines,
  getReceiptFontCss,
  normalizeReceiptPrintData,
} from '../lib/printer';
import type { OrderRecord, ReceiptSettings } from '../types';

interface ReceiptPreviewCardProps {
  order: OrderRecord;
  cfg: ReceiptSettings;
  showSampleBalance?: boolean;
}

const lbl = (val: string | undefined, fallback: string) => (val && val.trim() ? val.trim() : fallback);

export const ReceiptPreviewCard: React.FC<ReceiptPreviewCardProps> = ({
  order,
  cfg,
  showSampleBalance = false,
}) => {
  const d = normalizeReceiptPrintData(order, cfg);
  const is58 = cfg.paperWidth === '58mm';
  const paperWidthClass = is58 ? 'max-w-[244px]' : 'max-w-[336px]';
  const headerAlignClass =
    cfg.headerAlign === 'left' ? 'text-left' : cfg.headerAlign === 'right' ? 'text-right' : 'text-center';
  const footerAlignClass =
    cfg.footerAlign === 'left' ? 'text-left' : cfg.footerAlign === 'right' ? 'text-right' : 'text-center';

  const headerStyledLines = getPrintableHeaderLines(cfg);
  const footerStyledLines = getPrintableFooterLines(cfg);
  const bodyScale = (Number(cfg.bodyFontSize) || 18) / 18;
  const padPx = Math.max(6, Math.round((Number(cfg.paperSpacing) || 12) * 1.1));
  const lineMul = Math.min(2.0, Math.max(1.0, Number(cfg.lineSpacing) || 1.3));
  const metaSize = Math.round(10 * bodyScale);
  const itemTitleSize = Math.round(11 * bodyScale);
  const itemSubSize = Math.round(10 * bodyScale);
  const totalSize = Math.round(13 * bodyScale);

  return (
    <div className={`receipt-paper-surface w-full ${paperWidthClass} mx-auto bg-white border border-slate-300 rounded-lg overflow-hidden text-slate-900`}>
      <div style={{ paddingLeft: `${padPx}px`, paddingRight: `${padPx}px`, paddingTop: `${padPx}px`, paddingBottom: `${Math.max(12, padPx + (cfg.bottomFeedLines || 3) * 4)}px`, lineHeight: lineMul }} className="space-y-2">
        <div className={`${headerAlignClass} space-y-0.5`}>
          {cfg.headerLogo === 'custom' && cfg.headerLogoDataUrl ? (
            <div
              className={`mb-1.5 flex ${
                cfg.headerAlign === 'left'
                  ? 'justify-start'
                  : cfg.headerAlign === 'right'
                    ? 'justify-end'
                    : 'justify-center'
              }`}
            >
              <img src={cfg.headerLogoDataUrl} alt="Logo" className="w-12 h-12 object-contain rounded" />
            </div>
          ) : (cfg.headerLogo === 'store' || cfg.headerLogo === 'food' || cfg.headerLogo === 'coffee') ? (
            <div className="text-2xl mb-1 leading-none">
              {cfg.headerLogo === 'store' ? '🏪' : cfg.headerLogo === 'food' ? '🍜' : '☕'}
            </div>
          ) : null}
          {headerStyledLines.map((line, idx) => {
            const sz = Math.max(10, Math.round(line.fontSize * (is58 ? 0.72 : 0.8)));
            const alignCls =
              line.align === 'left' ? 'text-left' : line.align === 'right' ? 'text-right' : 'text-center';
            return (
              <div
                key={idx}
                className={`${alignCls} ${line.bold ? 'font-bold' : 'font-normal'} ${line.italic ? 'italic' : ''} ${
                  line.underline ? 'underline underline-offset-2' : ''
                } text-slate-900 break-words`}
                style={{
                  fontSize: `${sz}px`,
                  fontFamily: getReceiptFontCss(line.fontDesign),
                  lineHeight: lineMul,
                }}
              >
                {line.text}
              </div>
            );
          })}
        </div>

        <div className="border-t border-dashed border-slate-400 my-1.5" />

        <div className="space-y-0.5 text-slate-800 tabular-nums" style={{ fontSize: `${metaSize}px`, lineHeight: lineMul }}>
          <div>
            <b>Date:</b> {formatDateTimeDisplay(d.ts)}
          </div>
          <div>
            <b>{d.isPurchase ? 'Supplier' : 'Customer'}:</b> {d.v.customerName || 'Not Register'}
          </div>
          <div>
            <b>Cashier:</b> {d.v.cashierName || '-'}
          </div>
        </div>

        <div className="border-t border-dashed border-slate-400 my-1.5" />

        {cfg.template === 'template1' ? (
          <div className="divide-y divide-dotted divide-slate-200">
            {d.items.map((it, idx) => (
              <div key={idx} className="py-1">
                <div className="font-semibold text-slate-900" style={{ fontSize: `${itemTitleSize}px`, lineHeight: lineMul }}>
                  {idx + 1}. {it.name}
                </div>
                <div className="flex justify-between text-slate-700 mt-0.5 tabular-nums" style={{ fontSize: `${itemSubSize}px`, lineHeight: lineMul }}>
                  <span>
                    {it.price.toLocaleString()} × {it.qty} {it.unit}
                  </span>
                  <span className="font-bold text-slate-900">{it.total.toLocaleString()}</span>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div>
            <div className="grid grid-cols-12 gap-1 border-b border-dashed border-slate-400 pb-1 mb-1 font-bold text-slate-900" style={{ fontSize: `${itemSubSize}px` }}>
              <div className="col-span-5">{lbl(cfg.itemLabel, 'အမည်')}</div>
              <div className="col-span-2 text-center">{lbl(cfg.qtyLabel, 'ဦးရေ')}</div>
              <div className="col-span-2 text-right">{lbl(cfg.priceLabel, 'ဈေး')}</div>
              <div className="col-span-3 text-right">{lbl(cfg.amountLabel, 'သင့်ငွေ')}</div>
            </div>
            {d.items.map((it, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-1 py-0.5 text-slate-800 items-start tabular-nums" style={{ fontSize: `${itemSubSize}px`, lineHeight: lineMul }}>
                <div className="col-span-5 font-semibold break-words">{it.name}</div>
                <div className="col-span-2 text-center">
                  {it.qty}
                  {it.unit && <span className="block text-[8px] text-slate-500">{it.unit}</span>}
                </div>
                <div className="col-span-2 text-right">{it.price.toLocaleString()}</div>
                <div className="col-span-3 text-right font-bold text-slate-900">{it.total.toLocaleString()}</div>
              </div>
            ))}
          </div>
        )}

        <div className="border-t border-dashed border-slate-400 my-1.5" />

        <div className="space-y-0.5 tabular-nums" style={{ fontSize: `${itemTitleSize}px`, lineHeight: lineMul }}>
          {(cfg.showDiscount || cfg.showFee) ? (
            <>
              {(d.discount > 0 && cfg.showDiscount) || (d.fee > 0 && cfg.showFee) ? (
                <>
                  <div className="flex justify-between font-extrabold text-slate-950" style={{ fontSize: `${totalSize}px` }}>
                    <span>{lbl(cfg.subtotalLabel, 'Subtotal')}</span>
                    <span>
                      {d.subTotal.toLocaleString()} {d.currency}
                    </span>
                  </div>
                  {d.discount > 0 && cfg.showDiscount && (
                    <div className="flex justify-between text-slate-700">
                      <span>{lbl(cfg.discountLabel, 'Discount')}</span>
                      <span>
                        -{d.discount.toLocaleString()} {d.currency}
                      </span>
                    </div>
                  )}
                  {d.fee > 0 && cfg.showFee && (
                    <div className="flex justify-between text-slate-700">
                      <span>{lbl(cfg.feeLabel, 'Fee')}</span>
                      <span>
                        +{d.fee.toLocaleString()} {d.currency}
                      </span>
                    </div>
                  )}
                </>
              ) : (
                <div className="flex justify-between font-extrabold text-slate-950 pt-0.5" style={{ fontSize: `${totalSize}px` }}>
                  <span>{lbl(cfg.totalLabel, 'TOTAL')}</span>
                  <span>
                    {d.grandTotal.toLocaleString()} {d.currency}
                  </span>
                </div>
              )}
              <div className="flex justify-between text-slate-700">
                <span>{lbl(cfg.paidLabel, 'Paid')}</span>
                <span>
                  {d.paidAmt.toLocaleString()} {d.currency}
                </span>
              </div>
              {d.changeAmt > 0 && (
                <div className="flex justify-between text-slate-700">
                  <span>{lbl(cfg.changeLabel, 'Change')}</span>
                  <span>
                    {d.changeAmt.toLocaleString()} {d.currency}
                  </span>
                </div>
              )}
              {(d.balanceAmt > 0 || showSampleBalance) && (
                <div className="flex justify-between font-bold text-slate-900">
                  <span>{lbl(cfg.balanceLabel, 'ကျန်ငွေ')}</span>
                  <span>
                    {d.balanceAmt.toLocaleString()} {d.currency}
                  </span>
                </div>
              )}
            </>
          ) : (
            <div className="flex justify-between font-extrabold text-slate-950 pt-0.5" style={{ fontSize: `${totalSize}px` }}>
              <span>{lbl(cfg.totalLabel, 'TOTAL')}</span>
              <span>
                {d.grandTotal.toLocaleString()} {d.currency}
              </span>
            </div>
          )}
        </div>

        <div className="border-t border-dashed border-slate-400 pt-1 text-slate-700 space-y-0.5 tabular-nums" style={{ fontSize: `${metaSize}px`, lineHeight: lineMul }}>
          <div className="flex items-center justify-between gap-2">
            {cfg.showReceiptNo ? (
              <span>
                <b>No:</b> {d.rNo}
              </span>
            ) : (
              <span />
            )}
            <span className="font-semibold text-slate-800">{d.v.paymentMethod || 'CASH'}</span>
          </div>
          {d.v.note && (
            <div className="whitespace-pre-line">
              <b>Note:</b> {d.v.note}
            </div>
          )}
        </div>

        {footerStyledLines.length > 0 && (
          <>
            <div className="border-t border-dashed border-slate-400 my-1.5" />
            <div className={`${footerAlignClass} space-y-0.5 pt-0.5`}>
              {footerStyledLines.map((line, idx) => {
                const sz = Math.max(10, Math.round(line.fontSize * (is58 ? 0.8 : 0.85)));
                const alignCls =
                  line.align === 'left' ? 'text-left' : line.align === 'right' ? 'text-right' : 'text-center';
                return (
                  <div
                    key={idx}
                    className={`${alignCls} ${line.bold ? 'font-bold' : 'font-normal'} ${line.italic ? 'italic' : ''} ${
                      line.underline ? 'underline underline-offset-2' : ''
                    } text-slate-700 break-words`}
                    style={{
                      fontSize: `${sz}px`,
                      fontFamily: getReceiptFontCss(line.fontDesign),
                      lineHeight: lineMul,
                    }}
                  >
                    {line.text}
                  </div>
                );
              })}
            </div>
          </>
        )}

        <div className="pt-2 text-center text-[9px] font-mono text-slate-400">
          --- {cfg.paperWidth} · {cfg.template === 'template1' ? 'Compact' : 'Classic Columns'} ---
        </div>
      </div>
    </div>
  );
};
