import React, { useCallback, useEffect, useState } from 'react';
import { Calendar, DollarSign, FileText, Filter, Receipt, TrendingUp, X } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { formatDateTime, formatMoney } from '../../lib/format';
import { useSocket } from '../../context/SocketContext';
import { useSettings } from '../../context/SettingsContext';
import { useToast } from '../../context/ToastContext';
import InvoiceView from '../../components/InvoiceView';

export default function InvoicesPage() {
  const [invoices, setInvoices] = useState([]);
  const [summary, setSummary] = useState({ totalRevenue: 0, invoiceCount: 0, topDishes: [] });
  const [tableFilter, setTableFilter] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [selectedInvoice, setSelectedInvoice] = useState(null);

  const { socket } = useSocket();
  const { settings } = useSettings();
  const { addToast } = useToast();

  const loadInvoices = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (tableFilter) params.set('table', tableFilter);
      if (dateFilter) params.set('date', dateFilter);
      const qs = params.toString() ? `?${params.toString()}` : '';
      const data = await apiRequest(`/api/admin/invoices${qs}`);
      setInvoices(data.invoices || []);
      if (data.summary) setSummary(data.summary);
    } catch (err) {
      addToast(err.message || 'Failed to load invoices.', 'error');
    } finally {
      setLoading(false);
    }
  }, [tableFilter, dateFilter, addToast]);

  useEffect(() => {
    loadInvoices();
  }, [loadInvoices]);

  useEffect(() => {
    if (!socket) return;
    const onInvoiceCreated = () => loadInvoices();
    socket.on('invoice:created', onInvoiceCreated);
    return () => socket.off('invoice:created', onInvoiceCreated);
  }, [socket, loadInvoices]);

  return (
    <div className="space-y-6">
      {/* Daily Summary Cards */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm dark:border-stone-800 dark:bg-stone-900">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400">
            <span>Revenue ({summary.date || 'Today'})</span>
            <DollarSign className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-2 font-display text-3xl font-bold tabular-nums text-stone-900 dark:text-stone-100">
            {formatMoney(summary.totalRevenue, settings.currency)}
          </div>
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm dark:border-stone-800 dark:bg-stone-900">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400">
            <span>Invoices Generated</span>
            <FileText className="h-4 w-4 text-amber-600" />
          </div>
          <div className="mt-2 font-display text-3xl font-bold tabular-nums text-stone-900 dark:text-stone-100">
            {summary.invoiceCount}
          </div>
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm dark:border-stone-800 dark:bg-stone-900">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400">
            <span>Top Ordered Dishes</span>
            <TrendingUp className="h-4 w-4 text-amber-600" />
          </div>
          {summary.topDishes?.length ? (
            <ul className="mt-2 space-y-1 text-xs">
              {summary.topDishes.slice(0, 3).map((d) => (
                <li key={d.name} className="flex justify-between text-stone-700 dark:text-stone-300">
                  <span className="truncate pr-2">{d.name}</span>
                  <span className="font-bold tabular-nums">{d.count}×</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-stone-400">No orders completed yet on this date.</p>
          )}
        </div>
      </section>

      {/* Filters */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm dark:border-stone-800 dark:bg-stone-900">
        <div className="flex items-center gap-2 text-sm font-semibold text-stone-800 dark:text-stone-200">
          <Filter className="h-4 w-4 text-amber-600" />
          Filter Invoices
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            aria-label="Filter by table number"
            value={tableFilter}
            onChange={(e) => setTableFilter(e.target.value)}
            className="rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-900 focus:border-amber-500 focus:outline-none dark:border-stone-700 dark:bg-stone-800 dark:text-stone-100"
          >
            <option value="">All Tables</option>
            {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                Table {n}
              </option>
            ))}
          </select>

          <div className="relative">
            <Calendar className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
            <input
              type="date"
              aria-label="Filter by date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className="rounded-xl border border-stone-200 bg-white py-2 pl-9 pr-3 text-sm text-stone-900 focus:border-amber-500 focus:outline-none dark:border-stone-700 dark:bg-stone-800 dark:text-stone-100"
            />
          </div>

          {(tableFilter || dateFilter) && (
            <button
              type="button"
              onClick={() => {
                setTableFilter('');
                setDateFilter('');
              }}
              className="rounded-xl border border-stone-200 px-3 py-2 text-xs font-semibold text-stone-600 hover:bg-stone-100 dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-800"
            >
              Clear
            </button>
          )}
        </div>
      </section>

      {/* Invoices Table */}
      <section className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm dark:border-stone-800 dark:bg-stone-900">
        {loading ? (
          <div className="p-10 text-center text-sm text-stone-500">Loading invoices...</div>
        ) : invoices.length === 0 ? (
          <div className="p-12 text-center">
            <Receipt className="mx-auto h-10 w-10 text-stone-400" />
            <h3 className="mt-3 text-base font-semibold text-stone-900 dark:text-stone-100">
              No invoices found
            </h3>
            <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
              Invoices appear here automatically as soon as customers finish dining.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-stone-200 bg-stone-50 text-xs uppercase tracking-wider text-stone-500 dark:border-stone-800 dark:bg-stone-950/50 dark:text-stone-400">
                  <th className="px-5 py-3.5">Invoice #</th>
                  <th className="px-5 py-3.5">Table</th>
                  <th className="px-5 py-3.5">Date &amp; Time</th>
                  <th className="px-5 py-3.5 text-right">Items</th>
                  <th className="px-5 py-3.5 text-right">Total</th>
                  <th className="px-5 py-3.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                {invoices.map((inv) => {
                  const totalQty = (inv.items || []).reduce((sum, it) => sum + it.quantity, 0);
                  return (
                    <tr
                      key={inv.id}
                      onClick={() => setSelectedInvoice(inv)}
                      className="cursor-pointer transition hover:bg-amber-50/50 dark:hover:bg-stone-800/50"
                    >
                      <td className="px-5 py-4 font-mono text-xs font-semibold text-stone-900 dark:text-stone-100">
                        {inv.invoice_number}
                      </td>
                      <td className="px-5 py-4">
                        <span className="rounded-lg bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                          Table {inv.table_number}
                        </span>
                      </td>
                      <td className="px-5 py-4 text-stone-600 dark:text-stone-300">
                        {formatDateTime(inv.created_at)}
                      </td>
                      <td className="px-5 py-4 text-right tabular-nums text-stone-600 dark:text-stone-300">
                        {totalQty}
                      </td>
                      <td className="px-5 py-4 text-right font-bold tabular-nums text-stone-900 dark:text-stone-100">
                        {formatMoney(inv.total, inv.currency || settings.currency)}
                      </td>
                      <td className="px-5 py-4 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedInvoice(inv);
                          }}
                          className="rounded-lg border border-stone-200 px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100 dark:border-stone-700 dark:text-stone-200 dark:hover:bg-stone-800"
                        >
                          View
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Invoice Detail Modal */}
      {selectedInvoice && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl">
            <InvoiceView
              invoice={selectedInvoice}
              actionsSlot={
                <button
                  type="button"
                  onClick={() => setSelectedInvoice(null)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 px-4 py-2.5 text-sm font-semibold text-stone-700 hover:bg-stone-100 dark:border-stone-700 dark:text-stone-200 dark:hover:bg-stone-800"
                >
                  <X className="h-4 w-4" />
                  Close
                </button>
              }
            />
          </div>
        </div>
      )}
    </div>
  );
}
