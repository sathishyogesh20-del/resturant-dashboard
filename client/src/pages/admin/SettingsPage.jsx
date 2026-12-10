import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { KeyRound, Printer, QrCode, Save, Store } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { useSettings } from '../../context/SettingsContext';
import { useToast } from '../../context/ToastContext';

export default function SettingsPage() {
  const { settings, setSettings } = useSettings();
  const { addToast } = useToast();

  const [restaurantName, setRestaurantName] = useState(settings.restaurant_name);
  const [taxPercent, setTaxPercent] = useState(String(settings.tax_percent));
  const [currency, setCurrency] = useState(settings.currency);
  const [savingSettings, setSavingSettings] = useState(false);

  const [currentPasscode, setCurrentPasscode] = useState('');
  const [newPasscode, setNewPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [savingPasscode, setSavingPasscode] = useState(false);

  const [qrCards, setQrCards] = useState([]);

  useEffect(() => {
    setRestaurantName(settings.restaurant_name);
    setTaxPercent(String(settings.tax_percent));
    setCurrency(settings.currency);
  }, [settings]);

  useEffect(() => {
    const origin = window.location.origin;
    Promise.all(
      Array.from({ length: 10 }, (_, idx) => {
        const tableNum = idx + 1;
        const url = `${origin}/table/${tableNum}`;
        return QRCode.toDataURL(url, { width: 180, margin: 1 }).then((dataUrl) => ({
          tableNum,
          url,
          dataUrl,
        }));
      })
    )
      .then(setQrCards)
      .catch(() => {});
  }, []);

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const res = await apiRequest('/api/admin/settings', {
        method: 'PUT',
        body: {
          restaurant_name: restaurantName.trim(),
          tax_percent: Number(taxPercent),
          currency: currency.trim() || '$',
        },
      });
      setSettings(res.settings);
      addToast('Restaurant settings saved.', 'success');
    } catch (err) {
      addToast(err.message || 'Failed to save settings.', 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleChangePasscode = async (e) => {
    e.preventDefault();
    if (newPasscode.length < 6) {
      addToast('New passcode must be at least 6 characters.', 'error');
      return;
    }
    if (newPasscode !== confirmPasscode) {
      addToast('New passcodes do not match.', 'error');
      return;
    }

    setSavingPasscode(true);
    try {
      await apiRequest('/api/admin/change-passcode', {
        method: 'POST',
        body: { currentPasscode, newPasscode, confirmPasscode },
      });
      setCurrentPasscode('');
      setNewPasscode('');
      setConfirmPasscode('');
      addToast('Admin passcode updated successfully.', 'success');
    } catch (err) {
      addToast(err.message || 'Failed to change passcode.', 'error');
    } finally {
      setSavingPasscode(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="no-print grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Restaurant Settings */}
        <section className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm dark:border-stone-800 dark:bg-stone-900">
          <div className="flex items-center gap-2">
            <Store className="h-5 w-5 text-amber-600" />
            <h2 className="font-display text-xl font-bold text-stone-900 dark:text-stone-100">
              Restaurant &amp; Tax Settings
            </h2>
          </div>

          <form onSubmit={handleSaveSettings} className="mt-5 space-y-4">
            <div>
              <label
                htmlFor="settings-name"
                className="block text-xs font-semibold uppercase tracking-wider text-stone-600 dark:text-stone-400"
              >
                Restaurant Name
              </label>
              <input
                id="settings-name"
                type="text"
                required
                value={restaurantName}
                onChange={(e) => setRestaurantName(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-800"
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="settings-tax"
                  className="block text-xs font-semibold uppercase tracking-wider text-stone-600 dark:text-stone-400"
                >
                  Tax Rate (%)
                </label>
                <input
                  id="settings-tax"
                  type="number"
                  step="0.1"
                  min="0"
                  max="50"
                  required
                  value={taxPercent}
                  onChange={(e) => setTaxPercent(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm tabular-nums dark:border-stone-700 dark:bg-stone-800"
                />
              </div>

              <div>
                <label
                  htmlFor="settings-currency"
                  className="block text-xs font-semibold uppercase tracking-wider text-stone-600 dark:text-stone-400"
                >
                  Currency Symbol
                </label>
                <input
                  id="settings-currency"
                  type="text"
                  maxLength={5}
                  required
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-800"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={savingSettings}
              className="inline-flex items-center gap-2 rounded-xl bg-amber-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-amber-700 disabled:opacity-60"
            >
              <Save className="h-4 w-4" />
              {savingSettings ? 'Saving...' : 'Save Settings'}
            </button>
          </form>
        </section>

        {/* Change Passcode */}
        <section className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm dark:border-stone-800 dark:bg-stone-900">
          <div className="flex items-center gap-2">
            <KeyRound className="h-5 w-5 text-amber-600" />
            <h2 className="font-display text-xl font-bold text-stone-900 dark:text-stone-100">
              Change Admin Passcode
            </h2>
          </div>

          <form onSubmit={handleChangePasscode} className="mt-5 space-y-4">
            <div>
              <label
                htmlFor="current-pass"
                className="block text-xs font-semibold uppercase tracking-wider text-stone-600 dark:text-stone-400"
              >
                Current Passcode
              </label>
              <input
                id="current-pass"
                type="password"
                required
                value={currentPasscode}
                onChange={(e) => setCurrentPasscode(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-800"
              />
            </div>

            <div>
              <label
                htmlFor="new-pass"
                className="block text-xs font-semibold uppercase tracking-wider text-stone-600 dark:text-stone-400"
              >
                New Passcode (min 6 characters)
              </label>
              <input
                id="new-pass"
                type="password"
                required
                minLength={6}
                value={newPasscode}
                onChange={(e) => setNewPasscode(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-800"
              />
            </div>

            <div>
              <label
                htmlFor="confirm-pass"
                className="block text-xs font-semibold uppercase tracking-wider text-stone-600 dark:text-stone-400"
              >
                Confirm New Passcode
              </label>
              <input
                id="confirm-pass"
                type="password"
                required
                minLength={6}
                value={confirmPasscode}
                onChange={(e) => setConfirmPasscode(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-800"
              />
            </div>

            <button
              type="submit"
              disabled={savingPasscode}
              className="inline-flex items-center gap-2 rounded-xl bg-stone-900 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-stone-800 disabled:opacity-60 dark:bg-stone-100 dark:text-stone-900 dark:hover:bg-white"
            >
              <KeyRound className="h-4 w-4" />
              {savingPasscode ? 'Updating...' : 'Update Passcode'}
            </button>
          </form>
        </section>
      </div>

      {/* Printable Table QR Codes */}
      <section className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm dark:border-stone-800 dark:bg-stone-900">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <QrCode className="h-5 w-5 text-amber-600" />
              <h2 className="font-display text-xl font-bold text-stone-900 dark:text-stone-100">
                Table QR Codes (Tables 1–10)
              </h2>
            </div>
            <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
              Print and place these QR cards on each table for instant direct ordering.
            </p>
          </div>
          <button
            type="button"
            onClick={() => window.print()}
            className="no-print inline-flex items-center gap-2 rounded-xl border border-stone-200 px-4 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-100 dark:border-stone-700 dark:text-stone-200 dark:hover:bg-stone-800"
          >
            <Printer className="h-4 w-4" />
            Print QR Sheet
          </button>
        </div>

        <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-5">
          {qrCards.map((card) => (
            <div
              key={card.tableNum}
              className="flex flex-col items-center rounded-2xl border border-stone-200 bg-stone-50 p-4 text-center dark:border-stone-800 dark:bg-stone-950/60"
            >
              <span className="text-xs font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                {settings.restaurant_name}
              </span>
              <span className="mt-0.5 font-display text-lg font-bold text-stone-900 dark:text-stone-100">
                Table {card.tableNum}
              </span>
              <img
                src={card.dataUrl}
                alt={`QR code for Table ${card.tableNum}`}
                className="mt-2 h-32 w-32 rounded-lg bg-white p-1.5"
              />
              <span className="mt-2 break-all text-[10px] text-stone-400">
                /table/{card.tableNum}
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
