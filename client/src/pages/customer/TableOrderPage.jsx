import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Minus,
  Plus,
  Receipt,
  Search,
  ShoppingBag,
  Trash2,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { formatMoney, getDishImage } from '../../lib/format';
import { useSocket } from '../../context/SocketContext';
import { useSettings } from '../../context/SettingsContext';
import { useToast } from '../../context/ToastContext';
import ThemeToggle from '../../components/ThemeToggle';
import ConfirmModal from '../../components/ConfirmModal';
import OrderTracker from '../../components/OrderTracker';
import InvoiceView from '../../components/InvoiceView';
import { getStoredSessionId, setStoredSessionId } from './TableSelectPage';

// Deduplicate concurrent session initialization calls (e.g., React 18 StrictMode double mount)
const pendingSessionInit = new Map();

async function resolveOrStartTableSession(tableNumber) {
  if (pendingSessionInit.has(tableNumber)) {
    return pendingSessionInit.get(tableNumber);
  }

  const promise = (async () => {
    const savedSessionId = getStoredSessionId(tableNumber);
    let sessionData = null;

    if (savedSessionId) {
      try {
        const existing = await apiRequest(`/api/sessions/${savedSessionId}`);
        if (existing.session?.status === 'active') {
          sessionData = existing;
        } else {
          setStoredSessionId(tableNumber, null);
        }
      } catch {
        setStoredSessionId(tableNumber, null);
      }
    }

    if (!sessionData) {
      sessionData = await apiRequest(`/api/tables/${tableNumber}/session`, {
        method: 'POST',
        body: {},
      });
      setStoredSessionId(tableNumber, sessionData.session.id);
    }

    const menuRes = await apiRequest('/api/menu');
    return { sessionData, menuItems: menuRes.items || [] };
  })();

  pendingSessionInit.set(tableNumber, promise);
  try {
    return await promise;
  } finally {
    pendingSessionInit.delete(tableNumber);
  }
}

export default function TableOrderPage() {
  const { number } = useParams();
  const tableNumber = Number(number);
  const navigate = useNavigate();
  const { socket } = useSocket();
  const { settings } = useSettings();
  const { addToast } = useToast();

  const [session, setSession] = useState(null);
  const [menu, setMenu] = useState([]);
  const [orders, setOrders] = useState([]);
  const [invoice, setInvoice] = useState(null);
  const [occupiedError, setOccupiedError] = useState('');
  const [loading, setLoading] = useState(true);

  const [activeTab, setActiveTab] = useState('menu'); // 'menu' | 'orders'
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');

  const [cart, setCart] = useState([]); // [{ item, quantity }]
  const [orderNote, setOrderNote] = useState('');
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [placingOrder, setPlacingOrder] = useState(false);
  const [finishConfirmOpen, setFinishConfirmOpen] = useState(false);
  const [finishing, setFinishing] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function runInit() {
      if (!Number.isInteger(tableNumber) || tableNumber < 1 || tableNumber > 10) {
        setOccupiedError('Invalid table number. Please choose between Table 1 and Table 10.');
        setLoading(false);
        return;
      }

      setLoading(true);
      setOccupiedError('');
      setInvoice(null);
      setOrders([]);
      setCart([]);
      setOrderNote('');
      setActiveTab('menu');
      setMobileCartOpen(false);
      setFinishConfirmOpen(false);

      try {
        const { sessionData, menuItems } = await resolveOrStartTableSession(tableNumber);
        if (cancelled) return;
        setSession(sessionData.session);
        setOrders(sessionData.orders || []);
        setMenu(menuItems);
      } catch (err) {
        if (cancelled) return;
        if (err.status === 409) {
          setOccupiedError(`Table ${tableNumber} is currently occupied by another dining party.`);
        } else {
          setOccupiedError(err.message || 'Unable to load table.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    runInit();
    return () => {
      cancelled = true;
    };
  }, [tableNumber]);

  // Socket.IO room subscription & real-time updates
  useEffect(() => {
    if (!socket || !session?.id) return;

    socket.emit('join:session', session.id);

    const onOrderNew = (newOrder) => {
      if (newOrder.session_id !== session.id) return;
      setOrders((prev) => {
        if (prev.some((o) => o.id === newOrder.id)) return prev;
        return [...prev, newOrder];
      });
    };

    const onOrderStatus = (updatedOrder) => {
      if (updatedOrder.session_id !== session.id) return;
      setOrders((prev) => prev.map((o) => (o.id === updatedOrder.id ? updatedOrder : o)));
      const labelMap = {
        preparing: 'Kitchen started preparing your order!',
        ready: 'Your order is ready!',
        served: 'Your order has been served. Enjoy!',
      };
      if (labelMap[updatedOrder.status]) {
        addToast(labelMap[updatedOrder.status], 'success');
      }
    };

    const onMenuUpdated = (payload) => {
      if (payload?.items) {
        setMenu(payload.items);
        // Remove unavailable or deleted items from cart automatically
        setCart((prevCart) =>
          prevCart
            .map((entry) => {
              const latest = payload.items.find((m) => m.id === entry.item.id);
              if (!latest || !latest.available) return null;
              return { ...entry, item: latest };
            })
            .filter(Boolean)
        );
      }
    };

    const onSessionFinished = (payload) => {
      if (payload?.sessionId === session.id && payload?.invoice) {
        setStoredSessionId(tableNumber, null);
        setInvoice(payload.invoice);
      }
    };

    socket.on('order:new', onOrderNew);
    socket.on('order:status-updated', onOrderStatus);
    socket.on('menu:updated', onMenuUpdated);
    socket.on('session:finished', onSessionFinished);

    return () => {
      socket.off('order:new', onOrderNew);
      socket.off('order:status-updated', onOrderStatus);
      socket.off('menu:updated', onMenuUpdated);
      socket.off('session:finished', onSessionFinished);
    };
  }, [socket, session?.id, tableNumber, addToast]);

  const categories = useMemo(() => {
    const cats = Array.from(new Set(menu.map((m) => m.category))).sort();
    return ['All', ...cats];
  }, [menu]);

  const filteredMenu = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return menu.filter((item) => {
      const catMatch = selectedCategory === 'All' || item.category === selectedCategory;
      const qMatch =
        !q ||
        item.name.toLowerCase().includes(q) ||
        (item.description || '').toLowerCase().includes(q);
      return catMatch && qMatch;
    });
  }, [menu, selectedCategory, searchQuery]);

  const addToCart = (dish) => {
    if (!dish.available) return;
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.item.id === dish.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: Math.min(50, next[idx].quantity + 1) };
        return next;
      }
      return [...prev, { item: dish, quantity: 1 }];
    });
  };

  const updateCartQty = (dishId, delta) => {
    setCart((prev) =>
      prev
        .map((c) => (c.item.id === dishId ? { ...c, quantity: c.quantity + delta } : c))
        .filter((c) => c.quantity > 0)
    );
  };

  const removeFromCart = (dishId) => {
    setCart((prev) => prev.filter((c) => c.item.id !== dishId));
  };

  const cartCount = cart.reduce((sum, c) => sum + c.quantity, 0);
  const cartSubtotal = cart.reduce((sum, c) => sum + c.item.price * c.quantity, 0);
  const unservedCount = orders.filter((o) => o.status !== 'served').length;

  const handlePlaceOrder = async () => {
    if (!cart.length || !session?.id) return;
    setPlacingOrder(true);
    try {
      const res = await apiRequest(`/api/sessions/${session.id}/orders`, {
        method: 'POST',
        body: {
          items: cart.map((c) => ({ menuItemId: c.item.id, quantity: c.quantity })),
          note: orderNote.trim(),
        },
      });
      setOrders((prev) => (prev.some((o) => o.id === res.order.id) ? prev : [...prev, res.order]));
      setCart([]);
      setOrderNote('');
      setMobileCartOpen(false);
      setActiveTab('orders');
      addToast('Order sent! Your order has reached the kitchen.', 'success');
    } catch (err) {
      addToast(err.message || 'Could not place order.', 'error');
    } finally {
      setPlacingOrder(false);
    }
  };

  const handleFinishSession = async () => {
    if (!session?.id) return;
    setFinishing(true);
    try {
      const res = await apiRequest(`/api/sessions/${session.id}/finish`, {
        method: 'POST',
      });
      setStoredSessionId(tableNumber, null);
      setFinishConfirmOpen(false);
      setInvoice(res.invoice);
      addToast('Thank you! Your invoice is ready.', 'success');
    } catch (err) {
      addToast(err.message || 'Could not generate invoice.', 'error');
    } finally {
      setFinishing(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FAF8F5] dark:bg-[#111110]">
        <div className="text-center">
          <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-amber-600 border-t-transparent" />
          <p className="mt-3 text-sm font-medium text-stone-600 dark:text-stone-400">
            Setting up Table {tableNumber}...
          </p>
        </div>
      </div>
    );
  }

  if (occupiedError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FAF8F5] p-4 dark:bg-[#111110]">
        <div className="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-8 text-center shadow-sm dark:border-stone-800 dark:bg-stone-900">
          <UtensilsCrossed className="mx-auto h-10 w-10 text-amber-600" />
          <h2 className="mt-4 font-display text-2xl font-bold text-stone-900 dark:text-stone-100">
            Table Unavailable
          </h2>
          <p className="mt-2 text-sm text-stone-600 dark:text-stone-400">{occupiedError}</p>
          <Link
            to="/"
            className="mt-6 inline-flex items-center gap-2 rounded-xl bg-amber-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-amber-700"
          >
            <ArrowLeft className="h-4 w-4" />
            Choose Another Table
          </Link>
        </div>
      </div>
    );
  }

  if (invoice) {
    return (
      <div className="min-h-screen bg-[#FAF8F5] px-4 py-8 dark:bg-[#111110] sm:px-6">
        <div className="mx-auto max-w-2xl">
          <div className="no-print mb-6 flex items-center justify-between">
            <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="h-5 w-5" />
              <span className="text-sm font-semibold">
                Session closed • Table {tableNumber} is now available
              </span>
            </div>
            <ThemeToggle />
          </div>

          <InvoiceView
            invoice={invoice}
            actionsSlot={
              <button
                type="button"
                onClick={() => navigate('/')}
                className="inline-flex items-center gap-2 rounded-xl bg-stone-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-stone-800 dark:bg-stone-100 dark:text-stone-900 dark:hover:bg-white"
              >
                <ArrowLeft className="h-4 w-4" />
                Back to Tables
              </button>
            }
          />
        </div>
      </div>
    );
  }

  const renderCartPanel = (noteId) => (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-stone-200 pb-3 dark:border-stone-800">
        <h3 className="flex items-center gap-2 font-semibold text-stone-900 dark:text-stone-100">
          <ShoppingBag className="h-4 w-4 text-amber-600" />
          Current Tray ({cartCount})
        </h3>
        {mobileCartOpen && (
          <button
            type="button"
            onClick={() => setMobileCartOpen(false)}
            aria-label="Close tray"
            className="rounded-lg p-1 text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800 lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      {cart.length === 0 ? (
        <div className="my-8 text-center text-sm text-stone-500 dark:text-stone-400">
          Tap <span className="font-semibold text-amber-600">+ Add</span> on any dish to start
          building your order.
        </div>
      ) : (
        <>
          <ul className="mt-3 max-h-72 space-y-3 overflow-y-auto pr-1">
            {cart.map(({ item, quantity }) => (
              <li
                key={item.id}
                className="flex items-center justify-between gap-2 rounded-xl bg-stone-50 p-2.5 dark:bg-stone-800/70"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-stone-900 dark:text-stone-100">
                    {item.name}
                  </p>
                  <p className="text-xs tabular-nums text-stone-500 dark:text-stone-400">
                    {formatMoney(item.price, settings.currency)} each
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => updateCartQty(item.id, -1)}
                    aria-label={`Decrease ${item.name} quantity`}
                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-stone-200 bg-white text-stone-700 hover:bg-stone-100 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <span className="w-6 text-center text-sm font-semibold tabular-nums">
                    {quantity}
                  </span>
                  <button
                    type="button"
                    onClick={() => updateCartQty(item.id, 1)}
                    aria-label={`Increase ${item.name} quantity`}
                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-stone-200 bg-white text-stone-700 hover:bg-stone-100 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeFromCart(item.id)}
                    aria-label={`Remove ${item.name}`}
                    className="ml-1 rounded-lg p-1 text-stone-400 hover:text-rose-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </li>
            ))}
          </ul>

          <div className="mt-4">
            <label
              htmlFor={noteId}
              className="block text-xs font-medium text-stone-600 dark:text-stone-400"
            >
              Special instructions (optional)
            </label>
            <input
              id={noteId}
              type="text"
              maxLength={300}
              value={orderNote}
              onChange={(e) => setOrderNote(e.target.value)}
              placeholder="e.g. less spicy, no onions"
              className="mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/20 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-100"
            />
          </div>

          <div className="mt-4 border-t border-stone-200 pt-3 dark:border-stone-800">
            <div className="flex items-center justify-between text-sm font-semibold">
              <span className="text-stone-600 dark:text-stone-300">Round Subtotal</span>
              <span className="text-base tabular-nums text-stone-900 dark:text-stone-100">
                {formatMoney(cartSubtotal, settings.currency)}
              </span>
            </div>
            <button
              type="button"
              disabled={placingOrder}
              onClick={handlePlaceOrder}
              className="mt-3 w-full rounded-xl bg-amber-600 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-amber-700 focus:outline-none focus:ring-2 focus:ring-amber-500 disabled:opacity-60"
            >
              {placingOrder ? 'Sending to Kitchen...' : 'Place Order'}
            </button>
          </div>
        </>
      )}
    </div>
  );

  return (
    <div className="min-h-screen bg-[#FAF8F5] pb-24 dark:bg-[#111110] lg:pb-12">
      {/* Top Header */}
      <header className="sticky top-0 z-30 border-b border-stone-200/80 bg-white/90 backdrop-blur dark:border-stone-800 dark:bg-stone-950/90">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <Link
              to="/"
              aria-label="All tables"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-stone-200 text-stone-600 hover:bg-stone-100 dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-800"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-display text-lg font-bold text-stone-900 dark:text-stone-100">
                  {settings.restaurant_name}
                </h1>
                <span className="rounded-lg bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                  Table {tableNumber}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={orders.length === 0}
              onClick={() => setFinishConfirmOpen(true)}
              title={
                orders.length === 0
                  ? 'Place at least one order before finishing'
                  : 'Finish dining and get invoice'
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-stone-900 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-stone-800 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-amber-600 dark:hover:bg-amber-700 sm:text-sm"
            >
              <Receipt className="h-4 w-4" />
              Finish
            </button>
            <ThemeToggle />
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="mx-auto flex max-w-7xl items-center gap-2 px-4 pb-3 sm:px-6">
          <button
            type="button"
            onClick={() => setActiveTab('menu')}
            className={`rounded-xl px-4 py-1.5 text-sm font-semibold transition ${
              activeTab === 'menu'
                ? 'bg-amber-600 text-white shadow-sm'
                : 'bg-stone-100 text-stone-700 hover:bg-stone-200 dark:bg-stone-800 dark:text-stone-300 dark:hover:bg-stone-700'
            }`}
          >
            Menu
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('orders')}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-1.5 text-sm font-semibold transition ${
              activeTab === 'orders'
                ? 'bg-amber-600 text-white shadow-sm'
                : 'bg-stone-100 text-stone-700 hover:bg-stone-200 dark:bg-stone-800 dark:text-stone-300 dark:hover:bg-stone-700'
            }`}
          >
            Live Order Tracking
            {orders.length > 0 && (
              <span
                className={`rounded-full px-2 py-0.5 text-xs tabular-nums ${
                  activeTab === 'orders'
                    ? 'bg-white/20 text-white'
                    : 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300'
                }`}
              >
                {orders.length}
              </span>
            )}
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {activeTab === 'orders' ? (
          <div className="mx-auto max-w-3xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-display text-2xl font-bold text-stone-900 dark:text-stone-100">
                Your Live Orders
              </h2>
              <button
                type="button"
                onClick={() => setActiveTab('menu')}
                className="text-sm font-semibold text-amber-600 hover:underline dark:text-amber-400"
              >
                + Order Another Round
              </button>
            </div>
            <OrderTracker orders={orders} currency={settings.currency} />
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
            {/* Menu column */}
            <div className="lg:col-span-8">
              <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap gap-2">
                  {categories.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setSelectedCategory(cat)}
                      className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition sm:text-sm ${
                        selectedCategory === cat
                          ? 'bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900'
                          : 'border border-stone-200 bg-white text-stone-700 hover:bg-stone-100 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:bg-stone-800'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>

                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search dishes..."
                    aria-label="Search dishes"
                    className="w-full rounded-xl border border-stone-200 bg-white py-2 pl-9 pr-3 text-sm text-stone-900 placeholder:text-stone-400 focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/20 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100 sm:w-56"
                  />
                </div>
              </div>

              {filteredMenu.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-10 text-center text-sm text-stone-500 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-400">
                  No dishes match your filter.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {filteredMenu.map((dish) => {
                    const inCart = cart.find((c) => c.item.id === dish.id);
                    const isAvailable = Boolean(dish.available);
                    return (
                      <div
                        key={dish.id}
                        className={`flex flex-col overflow-hidden rounded-2xl border bg-white shadow-sm transition dark:bg-stone-900 ${
                          isAvailable
                            ? 'border-stone-200 hover:shadow-md dark:border-stone-800'
                            : 'border-stone-200/70 opacity-60 dark:border-stone-800/70'
                        }`}
                      >
                        <div className="relative h-40 w-full overflow-hidden bg-stone-100 dark:bg-stone-800">
                          <img
                            src={getDishImage(dish.image, dish.category)}
                            alt={dish.name}
                            className="h-full w-full object-cover"
                            onError={(e) => {
                              e.currentTarget.src = '/dishes/default.svg';
                            }}
                          />
                          <span className="absolute left-3 top-3 rounded-full bg-white/90 px-2.5 py-0.5 text-[11px] font-semibold text-stone-700 backdrop-blur dark:bg-stone-900/90 dark:text-stone-200">
                            {dish.category}
                          </span>
                          {!isAvailable && (
                            <span className="absolute right-3 top-3 rounded-full bg-rose-600 px-2.5 py-0.5 text-[11px] font-semibold text-white">
                              Unavailable
                            </span>
                          )}
                        </div>

                        <div className="flex flex-1 flex-col justify-between p-4">
                          <div>
                            <div className="flex items-start justify-between gap-2">
                              <h3 className="font-semibold text-stone-900 dark:text-stone-100">
                                {dish.name}
                              </h3>
                              <span className="shrink-0 font-bold tabular-nums text-amber-600 dark:text-amber-400">
                                {formatMoney(dish.price, settings.currency)}
                              </span>
                            </div>
                            {dish.description && (
                              <p className="mt-1 line-clamp-2 text-xs text-stone-500 dark:text-stone-400">
                                {dish.description}
                              </p>
                            )}
                          </div>

                          <div className="mt-4 flex items-center justify-between">
                            <span className="inline-flex items-center gap-1 text-xs text-stone-500 dark:text-stone-400">
                              <Clock className="h-3.5 w-3.5" />~{dish.prep_minutes} min
                            </span>

                            {!isAvailable ? (
                              <span className="text-xs font-medium text-stone-400">
                                Sold out
                              </span>
                            ) : inCart ? (
                              <div className="flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-50 px-2 py-1 dark:bg-amber-950/40">
                                <button
                                  type="button"
                                  onClick={() => updateCartQty(dish.id, -1)}
                                  aria-label={`Remove one ${dish.name}`}
                                  className="rounded-lg p-1 text-amber-700 hover:bg-amber-100 dark:text-amber-300 dark:hover:bg-amber-900/60"
                                >
                                  <Minus className="h-3.5 w-3.5" />
                                </button>
                                <span className="min-w-[1.25rem] text-center text-sm font-bold tabular-nums text-amber-900 dark:text-amber-200">
                                  {inCart.quantity}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => updateCartQty(dish.id, 1)}
                                  aria-label={`Add one more ${dish.name}`}
                                  className="rounded-lg p-1 text-amber-700 hover:bg-amber-100 dark:text-amber-300 dark:hover:bg-amber-900/60"
                                >
                                  <Plus className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => addToCart(dish)}
                                className="inline-flex items-center gap-1 rounded-xl bg-amber-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-amber-700 focus:outline-none focus:ring-2 focus:ring-amber-500"
                              >
                                <Plus className="h-3.5 w-3.5" />
                                Add
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Desktop Sticky Cart */}
            <aside className="hidden lg:col-span-4 lg:block">
              <div className="sticky top-32 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm dark:border-stone-800 dark:bg-stone-900">
                {renderCartPanel('desktop-order-note')}
              </div>
            </aside>
          </div>
        )}
      </main>

      {/* Mobile Bottom Cart Bar */}
      {activeTab === 'menu' && cartCount > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-stone-200 bg-white/95 p-3 backdrop-blur dark:border-stone-800 dark:bg-stone-950/95 lg:hidden">
          <button
            type="button"
            onClick={() => setMobileCartOpen(true)}
            className="flex w-full items-center justify-between rounded-xl bg-amber-600 px-4 py-3 text-sm font-semibold text-white shadow-lg"
          >
            <span className="flex items-center gap-2">
              <ShoppingBag className="h-4 w-4" />
              View Tray ({cartCount} {cartCount === 1 ? 'item' : 'items'})
            </span>
            <span className="tabular-nums">{formatMoney(cartSubtotal, settings.currency)}</span>
          </button>
        </div>
      )}

      {/* Mobile Cart Drawer */}
      {mobileCartOpen && (
        <div className="fixed inset-0 z-50 flex items-end bg-black/50 backdrop-blur-sm lg:hidden">
          <div className="w-full rounded-t-3xl border-t border-stone-200 bg-white p-5 shadow-2xl dark:border-stone-800 dark:bg-stone-900">
            {renderCartPanel('mobile-order-note')}
          </div>
        </div>
      )}

      <ConfirmModal
        open={finishConfirmOpen}
        title="Finish & Get Your Bill?"
        message="Are you sure you want to finish and get your bill?"
        warning={
          unservedCount > 0
            ? `Heads up: ${unservedCount} order${unservedCount > 1 ? 's are' : ' is'} not yet marked served by the kitchen.`
            : null
        }
        confirmLabel="Yes, Generate Invoice"
        loading={finishing}
        onConfirm={handleFinishSession}
        onCancel={() => setFinishConfirmOpen(false)}
      />
    </div>
  );
}
