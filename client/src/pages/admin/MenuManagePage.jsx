import React, { useCallback, useEffect, useState } from 'react';
import { Clock, Edit2, Plus, Trash2, Upload, X } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { formatMoney, getDishImage } from '../../lib/format';
import { useSettings } from '../../context/SettingsContext';
import { useToast } from '../../context/ToastContext';
import ConfirmModal from '../../components/ConfirmModal';

const emptyForm = {
  name: '',
  description: '',
  category: 'Main Course',
  price: '',
  prep_minutes: '12',
  image: '',
  available: true,
};

const SUGGESTED_CATEGORIES = ['Starters', 'Main Course', 'Drinks', 'Desserts'];

export default function MenuManagePage() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [imageFile, setImageFile] = useState(null);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const { settings } = useSettings();
  const { addToast } = useToast();

  const loadMenu = useCallback(async () => {
    try {
      const data = await apiRequest('/api/admin/menu');
      setItems(data.items || []);
    } catch (err) {
      addToast(err.message || 'Failed to load menu.', 'error');
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    loadMenu();
  }, [loadMenu]);

  const openAddModal = () => {
    setEditingItem(null);
    setForm(emptyForm);
    setImageFile(null);
    setModalOpen(true);
  };

  const openEditModal = (item) => {
    setEditingItem(item);
    setForm({
      name: item.name,
      description: item.description || '',
      category: item.category,
      price: String(item.price),
      prep_minutes: String(item.prep_minutes || 10),
      image: item.image || '',
      available: Boolean(item.available),
    });
    setImageFile(null);
    setModalOpen(true);
  };

  const handleSaveDish = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) {
      addToast('Dish name is required.', 'error');
      return;
    }
    setSaving(true);
    try {
      const payload = new FormData();
      payload.append('name', form.name.trim());
      payload.append('description', form.description.trim());
      payload.append('category', form.category.trim() || 'Main Course');
      payload.append('price', String(form.price));
      payload.append('prep_minutes', String(form.prep_minutes || 10));
      payload.append('available', String(form.available));
      if (imageFile) {
        payload.append('imageFile', imageFile);
      } else {
        payload.append('image', form.image.trim());
      }

      if (editingItem) {
        await apiRequest(`/api/admin/menu/${editingItem.id}`, {
          method: 'PUT',
          body: payload,
        });
        addToast(`Updated "${form.name.trim()}".`, 'success');
      } else {
        await apiRequest('/api/admin/menu', {
          method: 'POST',
          body: payload,
        });
        addToast(`Added "${form.name.trim()}" to the menu.`, 'success');
      }

      setModalOpen(false);
      await loadMenu();
    } catch (err) {
      addToast(err.message || 'Failed to save dish.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleAvailable = async (item) => {
    try {
      const res = await apiRequest(`/api/admin/menu/${item.id}/availability`, {
        method: 'PATCH',
        body: { available: !item.available },
      });
      setItems((prev) => prev.map((it) => (it.id === item.id ? res.item : it)));
      addToast(
        `"${item.name}" is now ${res.item.available ? 'Available' : 'Unavailable'}.`,
        'info'
      );
    } catch (err) {
      addToast(err.message || 'Failed to toggle availability.', 'error');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiRequest(`/api/admin/menu/${deleteTarget.id}`, { method: 'DELETE' });
      setItems((prev) => prev.filter((it) => it.id !== deleteTarget.id));
      addToast(`Removed "${deleteTarget.name}" from menu.`, 'success');
      setDeleteTarget(null);
    } catch (err) {
      addToast(err.message || 'Failed to remove dish.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-bold text-stone-900 dark:text-stone-100">
            Menu Management
          </h2>
          <p className="text-sm text-stone-500 dark:text-stone-400">
            Changes sync immediately to every customer table.
          </p>
        </div>

        <button
          type="button"
          onClick={openAddModal}
          className="inline-flex items-center gap-2 rounded-xl bg-amber-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-amber-700 focus:outline-none focus:ring-2 focus:ring-amber-500"
        >
          <Plus className="h-4 w-4" />
          Add New Dish
        </button>
      </div>

      {loading ? (
        <div className="p-10 text-center text-sm text-stone-500">Loading menu...</div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {items.map((item) => (
            <div
              key={item.id}
              className={`flex flex-col overflow-hidden rounded-2xl border bg-white shadow-sm dark:bg-stone-900 ${
                item.available
                  ? 'border-stone-200 dark:border-stone-800'
                  : 'border-stone-200/70 opacity-75 dark:border-stone-800/70'
              }`}
            >
              <div className="relative h-36 w-full bg-stone-100 dark:bg-stone-800">
                <img
                  src={getDishImage(item.image, item.category)}
                  alt={item.name}
                  className="h-full w-full object-cover"
                  onError={(e) => {
                    e.currentTarget.src = '/dishes/default.svg';
                  }}
                />
                <span className="absolute left-3 top-3 rounded-full bg-white/90 px-2.5 py-0.5 text-[11px] font-semibold text-stone-700 backdrop-blur dark:bg-stone-900/90 dark:text-stone-200">
                  {item.category}
                </span>
                <button
                  type="button"
                  onClick={() => handleToggleAvailable(item)}
                  className={`absolute right-3 top-3 rounded-full px-3 py-1 text-[11px] font-bold shadow-sm transition ${
                    item.available
                      ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                      : 'bg-rose-600 text-white hover:bg-rose-700'
                  }`}
                >
                  {item.available ? 'Available' : 'Unavailable'}
                </button>
              </div>

              <div className="flex flex-1 flex-col justify-between p-4">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="font-semibold text-stone-900 dark:text-stone-100">
                      {item.name}
                    </h3>
                    <span className="font-bold tabular-nums text-amber-600 dark:text-amber-400">
                      {formatMoney(item.price, settings.currency)}
                    </span>
                  </div>
                  <p className="mt-1 line-clamp-2 text-xs text-stone-500 dark:text-stone-400">
                    {item.description || 'No description provided.'}
                  </p>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-stone-100 pt-3 dark:border-stone-800">
                  <span className="inline-flex items-center gap-1 text-xs text-stone-500 dark:text-stone-400">
                    <Clock className="h-3.5 w-3.5" />
                    {item.prep_minutes} min
                  </span>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openEditModal(item)}
                      className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100 dark:border-stone-700 dark:text-stone-200 dark:hover:bg-stone-800"
                    >
                      <Edit2 className="h-3.5 w-3.5" />
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(item)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-400 dark:hover:bg-rose-950/40"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Remove
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Add / Edit Dish Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-stone-200 bg-white p-6 shadow-2xl dark:border-stone-800 dark:bg-stone-900">
            <div className="flex items-center justify-between border-b border-stone-200 pb-3 dark:border-stone-800">
              <h3 className="font-display text-xl font-bold text-stone-900 dark:text-stone-100">
                {editingItem ? 'Edit Dish' : 'Add New Dish'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close dish form"
                className="rounded-lg p-1 text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveDish} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-stone-600 dark:text-stone-400">
                  Dish Name *
                </label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="e.g. Grilled Sea Bass"
                  className="mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-800"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-stone-600 dark:text-stone-400">
                  Description
                </label>
                <textarea
                  rows={2}
                  value={form.description}
                  onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                  placeholder="Short appetizing description..."
                  className="mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-800"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-stone-600 dark:text-stone-400">
                    Category *
                  </label>
                  <input
                    list="dish-categories"
                    required
                    value={form.category}
                    onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
                    className="mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-800"
                  />
                  <datalist id="dish-categories">
                    {SUGGESTED_CATEGORIES.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-stone-600 dark:text-stone-400">
                    Price ({settings.currency}) *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={form.price}
                    onChange={(e) => setForm((f) => ({ ...f, price: e.target.value }))}
                    className="mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm tabular-nums dark:border-stone-700 dark:bg-stone-800"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-stone-600 dark:text-stone-400">
                    Prep (min)
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="180"
                    required
                    value={form.prep_minutes}
                    onChange={(e) => setForm((f) => ({ ...f, prep_minutes: e.target.value }))}
                    className="mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm tabular-nums dark:border-stone-700 dark:bg-stone-800"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-semibold uppercase tracking-wider text-stone-600 dark:text-stone-400">
                  Image URL or File Upload
                </label>
                <input
                  type="text"
                  value={form.image}
                  onChange={(e) => setForm((f) => ({ ...f, image: e.target.value }))}
                  placeholder="https://... or leave blank for category art"
                  className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-800"
                />
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-stone-300 px-3 py-2 text-xs font-medium text-stone-600 hover:bg-stone-50 dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-800">
                  <Upload className="h-4 w-4 text-amber-600" />
                  {imageFile ? imageFile.name : 'Or upload an image file (max 5 MB)'}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => setImageFile(e.target.files?.[0] || null)}
                  />
                </label>
              </div>

              <label className="flex items-center gap-2.5 text-sm font-medium text-stone-700 dark:text-stone-300">
                <input
                  type="checkbox"
                  checked={form.available}
                  onChange={(e) => setForm((f) => ({ ...f, available: e.target.checked }))}
                  className="h-4 w-4 rounded border-stone-300 text-amber-600 focus:ring-amber-500"
                />
                Available for customers to order
              </label>

              <div className="flex justify-end gap-2 border-t border-stone-100 pt-4 dark:border-stone-800">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border border-stone-200 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100 dark:border-stone-700 dark:text-stone-200 dark:hover:bg-stone-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-amber-600 px-5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-amber-700 disabled:opacity-60"
                >
                  {saving ? 'Saving...' : editingItem ? 'Save Changes' : 'Add Dish'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        variant="danger"
        title="Remove Dish?"
        message={
          deleteTarget
            ? `Are you sure you want to remove "${deleteTarget.name}" from the menu?`
            : ''
        }
        warning="Existing invoices and past order records will remain completely intact."
        confirmLabel="Remove Dish"
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
