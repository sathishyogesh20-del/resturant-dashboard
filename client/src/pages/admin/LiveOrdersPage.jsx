import React, { useCallback, useEffect, useState } from 'react';
import { ArrowRight, Bell, CheckCircle2, ChefHat, Clock, Flame, X } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import {
  formatDateTime,
  formatDurationHuman,
  formatElapsedMMSS,
  formatMoney,
  formatTimeOnly,
} from '../../lib/format';
import { useSocket } from '../../context/SocketContext';
import { useSettings } from '../../context/SettingsContext';
import { useToast } from '../../context/ToastContext';

const COLUMNS = [
  {
    key: 'new',
    title: 'New',
    nextStatus: 'preparing',
    actionLabel: 'Start Preparing',
    badgeClass: 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300',
    btnClass: 'bg-amber-600 hover:bg-amber-700 text-white',
    icon: Bell,
  },
  {
    key: 'preparing',
    title: 'Preparing',
    nextStatus: 'ready',
    actionLabel: 'Mark Ready',
    badgeClass: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300',
    btnClass: 'bg-emerald-600 hover:bg-emerald-700 text-white',
    icon: Flame,
  },
  {
    key: 'ready',
    title: 'Ready',
    nextStatus: 'served',
    actionLabel: 'Mark Served',
    badgeClass: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300',
    btnClass: 'bg-stone-900 hover:bg-stone-800 text-white dark:bg-stone-100 dark:text-stone-900',
    icon: ChefHat,
  },
  {
    key: 'served',
    title: 'Served',
    nextStatus: null,
    actionLabel: null,
    badgeClass: 'bg-stone-200 text-stone-700 dark:bg-stone-800 dark:text-stone-300',
    btnClass: '',
    icon: CheckCircle2,
  },
];

export default function LiveOrdersPage() {
  const [tables, setTables] = useState([]);
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [updatingOrderId, setUpdatingOrderId] = useState(null);
  const [selectedTableDetail, setSelectedTableDetail] = useState(null);
  const [nowMs, setNowMs] = useState(Date.now());

  const { socket } = useSocket();
  const { settings } = useSettings();
  const { addToast } = useToast();

  const loadDashboard = useCallback(async () => {
    try {
      const data = await apiRequest('/api/admin/dashboard');
      setTables(data.tables || []);
      setOrders(data.orders || []);
    } catch (err) {
      addToast(err.message || 'Failed to load live dashboard.', 'error');
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  // 1-second timer tick for live kitchen elapsed clocks
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!socket) return;

    const refresh = () => loadDashboard();

    const onOrderNew = (order) => {
      setOrders((prev) => (prev.some((o) => o.id === order.id) ? prev : [order, ...prev]));
      loadDashboard();
    };

    const onOrderStatus = (updated) => {
      setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
      setSelectedTableDetail((prev) => {
        if (!prev || prev.table.number !== updated.table_number) return prev;
        return {
          ...prev,
          orders: prev.orders.map((o) => (o.id === updated.id ? updated : o)),
        };
      });
    };

    socket.on('order:new', onOrderNew);
    socket.on('order:status-updated', onOrderStatus);
    socket.on('table:status-changed', refresh);
    socket.on('invoice:created', refresh);

    return () => {
      socket.off('order:new', onOrderNew);
      socket.off('order:status-updated', onOrderStatus);
      socket.off('table:status-changed', refresh);
      socket.off('invoice:created', refresh);
    };
  }, [socket, loadDashboard]);

  const handleAdvanceStatus = async (orderId, nextStatus) => {
    setUpdatingOrderId(orderId);
    try {
      const res = await apiRequest(`/api/admin/orders/${orderId}/status`, {
        method: 'PATCH',
        body: { status: nextStatus },
      });
      setOrders((prev) => prev.map((o) => (o.id === orderId ? res.order : o)));
    } catch (err) {
      addToast(err.message || 'Failed to update order status.', 'error');
    } finally {
      setUpdatingOrderId(null);
    }
  };

  const openTableModal = async (tableNumber) => {
    try {
      const data = await apiRequest(`/api/admin/tables/${tableNumber}`);
      setSelectedTableDetail(data);
    } catch (err) {
      addToast(err.message || 'Could not load table details.', 'error');
    }
  };

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <div className="h-9 w-9 animate-spin rounded-full border-4 border-amber-600 border-t-transparent" />
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* 10 Tables Overview Grid */}
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-display text-xl font-bold text-stone-900 dark:text-stone-100">
            Floor Overview (10 Tables)
          </h2>
          <span className="text-xs text-stone-500 dark:text-stone-400">
            Click any table for full session details
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5 lg:grid-cols-10">
          {tables.map((t) => {
            const occupied = t.status === 'occupied';
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => openTableModal(t.number)}
                className={`flex flex-col justify-between rounded-2xl border p-3.5 text-left transition hover:-translate-y-0.5 hover:shadow-md focus:outline-none focus:ring-2 focus:ring-amber-500 ${
                  occupied
                    ? 'border-amber-400 bg-amber-50/80 dark:border-amber-600/60 dark:bg-amber-950/30'
                    : 'border-stone-200 bg-white dark:border-stone-800 dark:bg-stone-900'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-stone-900 dark:text-stone-100">
                    T{t.number}
                  </span>
                  <span
                    className={`h-2.5 w-2.5 rounded-full ${
                      occupied ? 'bg-amber-500' : 'bg-emerald-500'
                    }`}
                    title={occupied ? 'Occupied' : 'Available'}
                  />
                </div>
                <div className="mt-2">
                  <div className="text-[11px] font-medium text-stone-500 dark:text-stone-400">
                    {occupied ? `${t.order_count || 0} round(s)` : 'Available'}
                  </div>
                  {occupied && t.earliest_active_order_at && (
                    <div className="mt-0.5 font-mono text-xs font-bold tabular-nums text-amber-700 dark:text-amber-300">
                      {formatElapsedMMSS(t.earliest_active_order_at, null, nowMs)}
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Kanban Order Columns */}
      <section>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-display text-xl font-bold text-stone-900 dark:text-stone-100">
            Live Kitchen Queue
          </h2>
          <span className="text-xs text-stone-500 dark:text-stone-400">
            Active table sessions only
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          {COLUMNS.map((col) => {
            const Icon = col.icon;
            const colOrders = orders.filter((o) => o.status === col.key);

            return (
              <div
                key={col.key}
                className="flex flex-col rounded-2xl border border-stone-200 bg-stone-100/70 p-3.5 dark:border-stone-800 dark:bg-stone-900/50"
              >
                <div className="mb-3 flex items-center justify-between px-1">
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold ${col.badgeClass}`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {col.title}
                    </span>
                  </div>
                  <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-bold tabular-nums text-stone-700 shadow-sm dark:bg-stone-800 dark:text-stone-200">
                    {colOrders.length}
                  </span>
                </div>

                <div className="space-y-3">
                  {colOrders.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-stone-300 p-6 text-center text-xs text-stone-400 dark:border-stone-700">
                      No {col.title.toLowerCase()} orders
                    </div>
                  ) : (
                    colOrders.map((order) => {
                      const timerStart =
                        order.status === 'preparing' ? order.preparing_at : order.placed_at;
                      const timerEnd =
                        order.status === 'ready' || order.status === 'served'
                          ? order.ready_at || order.served_at
                          : null;

                      return (
                        <div
                          key={order.id}
                          className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm dark:border-stone-800 dark:bg-stone-900"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => openTableModal(order.table_number)}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-stone-900 px-2.5 py-1 text-xs font-bold text-white hover:bg-stone-700 dark:bg-stone-100 dark:text-stone-900"
                            >
                              Table {order.table_number}
                              <span className="opacity-70">• R{order.round || 1}</span>
                            </button>

                            <span className="inline-flex items-center gap-1 font-mono text-xs font-semibold tabular-nums text-stone-600 dark:text-stone-300">
                              <Clock className="h-3.5 w-3.5 text-amber-600" />
                              {formatElapsedMMSS(timerStart, timerEnd, nowMs)}
                            </span>
                          </div>

                          <ul className="mt-3 space-y-1.5 text-sm">
                            {(order.items || []).map((item) => (
                              <li
                                key={item.id}
                                className="flex items-center justify-between text-stone-800 dark:text-stone-200"
                              >
                                <span>
                                  <span className="font-bold tabular-nums text-amber-600 dark:text-amber-400">
                                    {item.quantity}×
                                  </span>{' '}
                                  {item.name_snapshot}
                                </span>
                              </li>
                            ))}
                          </ul>

                          {order.note && (
                            <div className="mt-2.5 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
                              Note: {order.note}
                            </div>
                          )}

                          <div className="mt-3 flex items-center justify-between border-t border-stone-100 pt-2.5 text-[11px] text-stone-400 dark:border-stone-800">
                            <span>Placed {formatTimeOnly(order.placed_at)}</span>
                            <span>Est. ~{order.estimated_prep_minutes || 10}m</span>
                          </div>

                          {col.nextStatus && (
                            <button
                              type="button"
                              disabled={updatingOrderId === order.id}
                              onClick={() => handleAdvanceStatus(order.id, col.nextStatus)}
                              className={`mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold shadow-sm transition disabled:opacity-60 ${col.btnClass}`}
                            >
                              {updatingOrderId === order.id ? 'Updating...' : col.actionLabel}
                              <ArrowRight className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Table Detail Modal */}
      {selectedTableDetail && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-stone-200 bg-white p-6 shadow-2xl dark:border-stone-800 dark:bg-stone-900">
            <div className="flex items-start justify-between gap-3 border-b border-stone-200 pb-4 dark:border-stone-800">
              <div>
                <h3 className="font-display text-2xl font-bold text-stone-900 dark:text-stone-100">
                  Table {selectedTableDetail.table.number}
                </h3>
                <p className="mt-0.5 text-xs text-stone-500 dark:text-stone-400">
                  Status:{' '}
                  <span className="font-semibold capitalize">
                    {selectedTableDetail.table.status}
                  </span>
                  {selectedTableDetail.session &&
                    ` • Seated at ${formatDateTime(selectedTableDetail.session.started_at)}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedTableDetail(null)}
                aria-label="Close table details"
                className="rounded-lg p-1 text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {!selectedTableDetail.session ? (
              <p className="py-10 text-center text-sm text-stone-500 dark:text-stone-400">
                Table {selectedTableDetail.table.number} is currently available with no active
                session.
              </p>
            ) : selectedTableDetail.orders.length === 0 ? (
              <p className="py-10 text-center text-sm text-stone-500 dark:text-stone-400">
                Customer is seated and browsing the menu — no orders placed yet.
              </p>
            ) : (
              <div className="mt-4 space-y-4">
                {selectedTableDetail.orders.map((ord) => (
                  <div
                    key={ord.id}
                    className="rounded-xl border border-stone-200 p-4 dark:border-stone-800"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-bold text-stone-900 dark:text-stone-100">
                        Round {ord.round} •{' '}
                        <span className="capitalize text-amber-600 dark:text-amber-400">
                          {ord.status}
                        </span>
                      </span>
                      <span className="text-xs text-stone-500 dark:text-stone-400">
                        Placed {formatTimeOnly(ord.placed_at)}
                        {ord.preparing_at && ord.ready_at
                          ? ` • Prep: ${formatDurationHuman(ord.preparing_at, ord.ready_at)}`
                          : ''}
                      </span>
                    </div>

                    <ul className="mt-2.5 divide-y divide-stone-100 text-sm dark:divide-stone-800">
                      {ord.items.map((it) => (
                        <li key={it.id} className="flex justify-between py-1.5">
                          <span>
                            {it.quantity}× {it.name_snapshot}
                          </span>
                          <span className="tabular-nums font-medium">
                            {formatMoney(it.price_snapshot * it.quantity, settings.currency)}
                          </span>
                        </li>
                      ))}
                    </ul>

                    {ord.note && (
                      <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">
                        Note: {ord.note}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
