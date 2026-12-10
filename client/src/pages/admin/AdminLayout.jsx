import React, { useEffect, useRef, useState } from 'react';
import {
  ChefHat,
  LogOut,
  Receipt,
  Settings,
  UtensilsCrossed,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { useSocket } from '../../context/SocketContext';
import { useSettings } from '../../context/SettingsContext';
import { useToast } from '../../context/ToastContext';
import ThemeToggle from '../../components/ThemeToggle';
import LiveOrdersPage from './LiveOrdersPage';
import InvoicesPage from './InvoicesPage';
import MenuManagePage from './MenuManagePage';
import SettingsPage from './SettingsPage';

function playNewOrderChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(660, now);
    osc1.frequency.setValueAtTime(880, now + 0.12);
    gain1.gain.setValueAtTime(0.15, now);
    gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    osc1.connect(gain1);
    gain1.connect(ctx.destination);
    osc1.start(now);
    osc1.stop(now + 0.45);
  } catch {
    // ignore audio autoplay restrictions
  }
}

export default function AdminLayout({ onLogout }) {
  const [tab, setTab] = useState('orders'); // 'orders' | 'invoices' | 'menu' | 'settings'
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [newOrderPulse, setNewOrderPulse] = useState(0);
  const soundRef = useRef(soundEnabled);
  soundRef.current = soundEnabled;

  const { socket, connected } = useSocket();
  const { settings } = useSettings();
  const { addToast } = useToast();

  useEffect(() => {
    if (!socket) return;
    socket.emit('join:admin');

    const onOrderNew = (order) => {
      if (soundRef.current) {
        playNewOrderChime();
      }
      setNewOrderPulse((n) => n + 1);
      addToast(
        `New order from Table ${order.table_number} (${order.items?.length || 1} dish types)`,
        'info',
        5500
      );
    };

    socket.on('order:new', onOrderNew);
    return () => {
      socket.off('order:new', onOrderNew);
    };
  }, [socket, addToast]);

  const handleLogout = async () => {
    try {
      await apiRequest('/api/admin/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    onLogout();
  };

  const navItems = [
    { id: 'orders', label: 'Live Orders', icon: ChefHat },
    { id: 'invoices', label: 'Invoices', icon: Receipt },
    { id: 'menu', label: 'Menu', icon: UtensilsCrossed },
    { id: 'settings', label: 'Settings & QR', icon: Settings },
  ];

  return (
    <div className="min-h-screen bg-[#FAF8F5] dark:bg-[#111110]">
      <header className="no-print sticky top-0 z-30 border-b border-stone-200/80 bg-white/95 backdrop-blur dark:border-stone-800 dark:bg-stone-950/95">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-600 text-white shadow-sm">
              <ChefHat className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-display text-lg font-bold text-stone-900 dark:text-stone-100">
                  {settings.restaurant_name}
                </h1>
                <span className="rounded-full bg-stone-900 px-2.5 py-0.5 text-[11px] font-semibold text-white dark:bg-stone-100 dark:text-stone-900">
                  Admin
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-xs text-stone-500 dark:text-stone-400">
                <span
                  className={`h-2 w-2 rounded-full ${
                    connected ? 'bg-emerald-500' : 'bg-amber-500 animate-pulse'
                  }`}
                />
                {connected ? 'Live kitchen sync active' : 'Reconnecting...'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSoundEnabled((v) => !v)}
              title={soundEnabled ? 'Mute new order sound' : 'Enable new order sound'}
              aria-label={soundEnabled ? 'Mute new order sound' : 'Enable new order sound'}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 text-xs font-semibold text-stone-700 shadow-sm hover:bg-stone-100 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200 dark:hover:bg-stone-700"
            >
              {soundEnabled ? (
                <Volume2 className="h-4 w-4 text-amber-600" />
              ) : (
                <VolumeX className="h-4 w-4 text-stone-400" />
              )}
              <span className="hidden sm:inline">{soundEnabled ? 'Alerts On' : 'Muted'}</span>
            </button>

            <ThemeToggle />

            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3.5 text-xs font-semibold text-stone-700 shadow-sm transition hover:bg-rose-50 hover:text-rose-700 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200 dark:hover:bg-rose-950/40 dark:hover:text-rose-300"
            >
              <LogOut className="h-4 w-4" />
              Logout
            </button>
          </div>
        </div>

        {/* Admin Tabs */}
        <nav
          aria-label="Admin navigation"
          className="mx-auto flex max-w-7xl gap-2 overflow-x-auto px-4 pb-3 sm:px-6"
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id);
                  if (item.id === 'orders') setNewOrderPulse(0);
                }}
                className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
                  active
                    ? 'bg-amber-600 text-white shadow-sm'
                    : 'bg-stone-100 text-stone-700 hover:bg-stone-200 dark:bg-stone-800 dark:text-stone-300 dark:hover:bg-stone-700'
                }`}
              >
                <Icon className="h-4 w-4" />
                {item.label}
                {item.id === 'orders' && newOrderPulse > 0 && !active && (
                  <span className="rounded-full bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                    {newOrderPulse}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {tab === 'orders' && <LiveOrdersPage />}
        {tab === 'invoices' && <InvoicesPage />}
        {tab === 'menu' && <MenuManagePage />}
        {tab === 'settings' && <SettingsPage />}
      </main>
    </div>
  );
}
