import React, { useEffect, useState } from 'react';
import { Check, ChefHat, Clock, Flame, BellRing, Utensils } from 'lucide-react';
import { formatDurationHuman, formatElapsedMMSS, formatMoney, formatTimeOnly } from '../lib/format';

const STEPS = [
  { key: 'placed', label: 'Order Placed', icon: Utensils },
  { key: 'received', label: 'Received by Kitchen', icon: BellRing },
  { key: 'preparing', label: 'Preparing', icon: Flame },
  { key: 'ready', label: 'Ready', icon: ChefHat },
  { key: 'served', label: 'Served', icon: Check },
];

function getStepState(order) {
  const status = order.status;
  // Determine completed/active indices across the 5 customer-facing steps
  if (status === 'served') return { activeIdx: 4, doneUpTo: 4 };
  if (status === 'ready') return { activeIdx: 3, doneUpTo: 3 };
  if (status === 'preparing') return { activeIdx: 2, doneUpTo: 1 };
  // status === 'new': Order Placed & Received by Kitchen are both reached
  return { activeIdx: 1, doneUpTo: 1 };
}

export default function OrderTracker({ orders, currency = '$' }) {
  const [nowMs, setNowMs] = useState(Date.now());

  useEffect(() => {
    const hasActiveTimer = orders.some((o) => o.status === 'preparing' || o.status === 'new');
    if (!hasActiveTimer) return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [orders]);

  if (!orders.length) {
    return (
      <div className="rounded-2xl border border-dashed border-stone-300 bg-white/70 p-10 text-center dark:border-stone-700 dark:bg-stone-900/60">
        <ChefHat className="mx-auto h-10 w-10 text-stone-400" />
        <h3 className="mt-3 text-base font-semibold text-stone-900 dark:text-stone-100">
          No orders placed yet
        </h3>
        <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
          Browse the menu and place your first order to track live kitchen progress here.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {[...orders].reverse().map((order) => {
        const { activeIdx, doneUpTo } = getStepState(order);
        const isPreparing = order.status === 'preparing';
        const isReadyOrServed = order.status === 'ready' || order.status === 'served';

        return (
          <div
            key={order.id}
            className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm transition dark:border-stone-800 dark:bg-stone-900"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="rounded-lg bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                    Round {order.round || 1}
                  </span>
                  <span className="text-xs text-stone-500 dark:text-stone-400">
                    Placed at {formatTimeOnly(order.placed_at)}
                  </span>
                </div>

                {order.received_at && (
                  <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                    <Check className="h-3.5 w-3.5" />
                    Your order has reached the kitchen
                  </p>
                )}
              </div>

              <div className="flex flex-col items-end gap-1">
                {isPreparing && order.preparing_at && (
                  <div className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500/10 px-3 py-1.5 text-sm font-bold tabular-nums text-amber-700 dark:bg-amber-500/20 dark:text-amber-300">
                    <Clock className="h-4 w-4 animate-pulse" />
                    Preparing for {formatElapsedMMSS(order.preparing_at, null, nowMs)}
                  </div>
                )}
                {isReadyOrServed && order.preparing_at && order.ready_at && (
                  <div className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold tabular-nums text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
                    <Clock className="h-3.5 w-3.5" />
                    Prepared in {formatDurationHuman(order.preparing_at, order.ready_at)}
                  </div>
                )}
                {order.estimated_prep_minutes > 0 && order.status !== 'served' && (
                  <span className="text-xs text-stone-500 dark:text-stone-400">
                    Est. prep time: ~{order.estimated_prep_minutes} min
                  </span>
                )}
              </div>
            </div>

            {/* 5-step progress tracker */}
            <div className="mt-6">
              <div className="grid grid-cols-5 gap-1 sm:gap-2">
                {STEPS.map((step, idx) => {
                  const Icon = step.icon;
                  const completed = idx <= doneUpTo;
                  const active = idx === activeIdx && order.status !== 'served';
                  return (
                    <div key={step.key} className="flex flex-col items-center text-center">
                      <div
                        className={`flex h-9 w-9 items-center justify-center rounded-full border-2 transition-all sm:h-10 sm:w-10 ${
                          completed
                            ? 'border-amber-600 bg-amber-600 text-white'
                            : active
                              ? 'border-amber-500 bg-amber-50 text-amber-600 ring-4 ring-amber-500/20 dark:bg-amber-950/60 dark:text-amber-300'
                              : 'border-stone-200 bg-stone-50 text-stone-400 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-500'
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                      </div>
                      <span
                        className={`mt-1.5 text-[11px] font-medium leading-tight sm:text-xs ${
                          completed || active
                            ? 'text-stone-900 dark:text-stone-100'
                            : 'text-stone-400 dark:text-stone-500'
                        }`}
                      >
                        {step.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Items in this round */}
            <div className="mt-5 rounded-xl bg-stone-50 p-3.5 dark:bg-stone-800/60">
              <ul className="divide-y divide-stone-200/70 text-sm dark:divide-stone-700/60">
                {(order.items || []).map((item) => (
                  <li key={item.id} className="flex items-center justify-between py-1.5">
                    <span className="text-stone-800 dark:text-stone-200">
                      <span className="font-semibold tabular-nums">{item.quantity}×</span>{' '}
                      {item.name_snapshot}
                    </span>
                    <span className="font-medium tabular-nums text-stone-600 dark:text-stone-300">
                      {formatMoney(item.price_snapshot * item.quantity, currency)}
                    </span>
                  </li>
                ))}
              </ul>
              {order.note && (
                <p className="mt-2 border-t border-stone-200/70 pt-2 text-xs text-stone-600 dark:border-stone-700/60 dark:text-stone-400">
                  <span className="font-semibold">Kitchen Note:</span> {order.note}
                </p>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
