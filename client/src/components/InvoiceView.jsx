import React from 'react';
import { Download, Printer, Receipt, Clock, UtensilsCrossed } from 'lucide-react';
import {
  formatDateTime,
  formatDurationHuman,
  formatMoney,
  formatTimeOnly,
} from '../lib/format';
import { downloadInvoicePdf } from '../lib/pdf';

export default function InvoiceView({ invoice, actionsSlot = null }) {
  if (!invoice) return null;
  const currency = invoice.currency || '$';
  const duration = invoice.started_at
    ? formatDurationHuman(invoice.started_at, invoice.ended_at || invoice.created_at)
    : null;

  return (
    <div className="print-only-card rounded-2xl border border-stone-200 bg-white p-6 shadow-sm dark:border-stone-800 dark:bg-stone-900 sm:p-8">
      <div className="flex flex-col justify-between gap-4 border-b border-stone-200 pb-6 dark:border-stone-800 sm:flex-row sm:items-start">
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400">
            <Receipt className="h-4 w-4" />
            Dining Invoice
          </div>
          <h2 className="mt-1 font-display text-2xl font-bold text-stone-900 dark:text-stone-100">
            {invoice.restaurant_name}
          </h2>
          <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
            Issued {formatDateTime(invoice.created_at)}
          </p>
        </div>

        <div className="rounded-xl bg-stone-50 px-4 py-3 text-sm dark:bg-stone-800/70">
          <div className="font-mono text-xs font-semibold text-stone-500 dark:text-stone-400">
            {invoice.invoice_number}
          </div>
          <div className="mt-1 text-base font-bold text-stone-900 dark:text-stone-100">
            Table {invoice.table_number}
          </div>
          {duration && (
            <div className="mt-1 flex items-center gap-1.5 text-xs text-stone-600 dark:text-stone-300">
              <Clock className="h-3.5 w-3.5" />
              Total time spent: {duration}
            </div>
          )}
        </div>
      </div>

      {invoice.order_times && invoice.order_times.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-stone-500 dark:text-stone-400">
          <span className="inline-flex items-center gap-1 font-medium text-stone-700 dark:text-stone-300">
            <UtensilsCrossed className="h-3.5 w-3.5" /> Order times:
          </span>
          {invoice.order_times.map((ord, idx) => (
            <span
              key={ord.id || idx}
              className="rounded-full bg-stone-100 px-2.5 py-0.5 tabular-nums dark:bg-stone-800"
            >
              Round {idx + 1}: {formatTimeOnly(ord.placed_at)}
              {ord.ready_at ? ` → Ready ${formatTimeOnly(ord.ready_at)}` : ''}
            </span>
          ))}
        </div>
      )}

      <div className="mt-6 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-stone-200 text-xs uppercase tracking-wider text-stone-500 dark:border-stone-800 dark:text-stone-400">
              <th className="py-2.5 pr-3">Dish</th>
              <th className="px-3 py-2.5 text-right">Qty</th>
              <th className="px-3 py-2.5 text-right">Unit Price</th>
              <th className="py-2.5 pl-3 text-right">Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100 dark:divide-stone-800/80">
            {(invoice.items || []).map((item, idx) => (
              <tr key={`${item.name}-${idx}`}>
                <td className="py-3 pr-3">
                  <div className="font-medium text-stone-900 dark:text-stone-100">{item.name}</div>
                  {item.round && (
                    <div className="text-xs text-stone-400 dark:text-stone-500">
                      Round {item.round} • {formatTimeOnly(item.placed_at)}
                    </div>
                  )}
                </td>
                <td className="px-3 py-3 text-right tabular-nums text-stone-700 dark:text-stone-300">
                  {item.quantity}
                </td>
                <td className="px-3 py-3 text-right tabular-nums text-stone-700 dark:text-stone-300">
                  {formatMoney(item.unit_price, currency)}
                </td>
                <td className="py-3 pl-3 text-right font-semibold tabular-nums text-stone-900 dark:text-stone-100">
                  {formatMoney(item.line_total, currency)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-6 flex flex-col items-end border-t border-stone-200 pt-4 dark:border-stone-800">
        <div className="w-full max-w-xs space-y-2 text-sm">
          <div className="flex justify-between text-stone-600 dark:text-stone-400">
            <span>Subtotal</span>
            <span className="tabular-nums">{formatMoney(invoice.subtotal, currency)}</span>
          </div>
          <div className="flex justify-between text-stone-600 dark:text-stone-400">
            <span>Tax ({invoice.tax_percent ?? 5}%)</span>
            <span className="tabular-nums">{formatMoney(invoice.tax, currency)}</span>
          </div>
          <div className="flex justify-between border-t border-stone-200 pt-2 text-base font-bold text-stone-900 dark:border-stone-800 dark:text-stone-100">
            <span>Grand Total</span>
            <span className="tabular-nums text-amber-600 dark:text-amber-400">
              {formatMoney(invoice.total, currency)}
            </span>
          </div>
        </div>
      </div>

      <div className="no-print mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-stone-100 pt-5 dark:border-stone-800">
        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 rounded-xl border border-stone-200 bg-white px-4 py-2.5 text-sm font-semibold text-stone-700 shadow-sm transition hover:bg-stone-50 focus:outline-none focus:ring-2 focus:ring-amber-500 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200 dark:hover:bg-stone-700"
          >
            <Printer className="h-4 w-4" />
            Print Invoice
          </button>
          <button
            type="button"
            onClick={() => downloadInvoicePdf(invoice)}
            className="inline-flex items-center gap-2 rounded-xl bg-amber-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-amber-700 focus:outline-none focus:ring-2 focus:ring-amber-500"
          >
            <Download className="h-4 w-4" />
            Download PDF
          </button>
        </div>
        {actionsSlot}
      </div>
    </div>
  );
}
