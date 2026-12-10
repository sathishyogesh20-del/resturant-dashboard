import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { UtensilsCrossed, Users, ArrowRight, Sparkles } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { useSocket } from '../../context/SocketContext';
import { useSettings } from '../../context/SettingsContext';
import { useToast } from '../../context/ToastContext';
import ThemeToggle from '../../components/ThemeToggle';

export function getStoredSessionId(tableNumber) {
  try {
    return localStorage.getItem(`bistro_session_table_${tableNumber}`);
  } catch {
    return null;
  }
}

export function setStoredSessionId(tableNumber, sessionId) {
  try {
    if (sessionId) {
      localStorage.setItem(`bistro_session_table_${tableNumber}`, sessionId);
    } else {
      localStorage.removeItem(`bistro_session_table_${tableNumber}`);
    }
  } catch {
    // ignore storage errors
  }
}

export default function TableSelectPage() {
  const [tables, setTables] = useState([]);
  const [loading, setLoading] = useState(true);
  const [joiningTable, setJoiningTable] = useState(null);
  const { socket } = useSocket();
  const { settings } = useSettings();
  const { addToast } = useToast();
  const navigate = useNavigate();

  const loadTables = async () => {
    try {
      const data = await apiRequest('/api/tables');
      setTables(data.tables || []);
    } catch (err) {
      addToast(err.message || 'Failed to load tables.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTables();
  }, []);

  useEffect(() => {
    if (!socket) return;
    const onTableChange = () => {
      loadTables();
    };
    socket.on('table:status-changed', onTableChange);
    return () => socket.off('table:status-changed', onTableChange);
  }, [socket]);

  const handleSelectTable = async (table) => {
    const savedSession = getStoredSessionId(table.number);
    const isMyActiveTable =
      table.status === 'occupied' && savedSession && savedSession === table.active_session_id;

    if (table.status === 'occupied' && !isMyActiveTable) {
      addToast(`Table ${table.number} is currently occupied.`, 'error');
      return;
    }

    setJoiningTable(table.number);
    try {
      const res = await apiRequest(`/api/tables/${table.number}/session`, {
        method: 'POST',
        body: { sessionId: savedSession || '' },
      });
      setStoredSessionId(table.number, res.session.id);
      navigate(`/table/${table.number}`);
    } catch (err) {
      addToast(err.message || 'Unable to start table session.', 'error');
      loadTables();
    } finally {
      setJoiningTable(null);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF8F5] dark:bg-[#111110]">
      <header className="border-b border-stone-200/80 bg-white/80 backdrop-blur dark:border-stone-800 dark:bg-stone-950/80">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-600 text-white shadow-sm">
              <UtensilsCrossed className="h-5 w-5" />
            </div>
            <div>
              <h1 className="font-display text-lg font-bold text-stone-900 dark:text-stone-100 sm:text-xl">
                {settings.restaurant_name}
              </h1>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Table Self-Ordering &amp; Live Kitchen Tracking
              </p>
            </div>
          </div>
          <ThemeToggle />
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
        <div className="mb-8 text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
            <Sparkles className="h-3.5 w-3.5" />
            No signup needed • Instant kitchen sync
          </span>
          <h2 className="mt-3 font-display text-3xl font-bold tracking-tight text-stone-900 dark:text-stone-100 sm:text-4xl">
            Select Your Table
          </h2>
          <p className="mx-auto mt-2 max-w-lg text-sm text-stone-600 dark:text-stone-400">
            Tap an available table to browse our menu, send orders straight to the kitchen, and get
            your instant bill when you finish.
          </p>
        </div>

        {loading ? (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-5">
            {Array.from({ length: 10 }).map((_, idx) => (
              <div
                key={idx}
                className="h-36 animate-pulse rounded-2xl border border-stone-200 bg-white/60 dark:border-stone-800 dark:bg-stone-900/60"
              />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-5">
            {tables.map((table) => {
              const savedSession = getStoredSessionId(table.number);
              const isMine =
                table.status === 'occupied' &&
                savedSession &&
                savedSession === table.active_session_id;
              const isOccupiedOther = table.status === 'occupied' && !isMine;
              const isBusy = joiningTable === table.number;

              return (
                <button
                  key={table.id}
                  type="button"
                  disabled={isOccupiedOther || isBusy}
                  onClick={() => handleSelectTable(table)}
                  aria-label={`Table ${table.number} - ${
                    isMine ? 'Resume your session' : table.status
                  }`}
                  className={`group relative flex flex-col justify-between rounded-2xl border p-5 text-left transition-all focus:outline-none focus:ring-2 focus:ring-amber-500 ${
                    isMine
                      ? 'border-amber-500 bg-amber-50/80 shadow-md hover:-translate-y-0.5 dark:border-amber-500/70 dark:bg-amber-950/30'
                      : isOccupiedOther
                        ? 'cursor-not-allowed border-stone-200 bg-stone-100/80 opacity-65 dark:border-stone-800 dark:bg-stone-900/50'
                        : 'border-stone-200 bg-white shadow-sm hover:-translate-y-0.5 hover:border-amber-400 hover:shadow-md dark:border-stone-800 dark:bg-stone-900 dark:hover:border-amber-500/60'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        isMine
                          ? 'bg-amber-600 text-white'
                          : table.status === 'available'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : 'bg-stone-200 text-stone-700 dark:bg-stone-800 dark:text-stone-400'
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          isMine
                            ? 'bg-white'
                            : table.status === 'available'
                              ? 'bg-emerald-500'
                              : 'bg-stone-500'
                        }`}
                      />
                      {isMine ? 'Your Table' : table.status === 'available' ? 'Available' : 'Occupied'}
                    </span>
                    <Users className="h-4 w-4 text-stone-400" />
                  </div>

                  <div className="mt-5">
                    <div className="text-xs font-medium uppercase tracking-wider text-stone-400 dark:text-stone-500">
                      Table
                    </div>
                    <div className="mt-0.5 flex items-baseline justify-between">
                      <span className="font-display text-3xl font-bold tabular-nums text-stone-900 dark:text-stone-100">
                        {table.number}
                      </span>
                      {!isOccupiedOther && (
                        <ArrowRight className="h-4 w-4 text-amber-600 opacity-0 transition group-hover:translate-x-0.5 group-hover:opacity-100 dark:text-amber-400" />
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
