export function formatMoney(amount, currency = '$') {
  const num = Number(amount) || 0;
  return `${currency}${num.toFixed(2)}`;
}

export function formatDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString([], {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatTimeOnly(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function formatElapsedMMSS(startIso, endIso = null, nowMs = Date.now()) {
  if (!startIso) return '00:00';
  const startMs = new Date(startIso).getTime();
  const finishMs = endIso ? new Date(endIso).getTime() : nowMs;
  const diffSec = Math.max(0, Math.floor((finishMs - startMs) / 1000));
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatDurationHuman(startIso, endIso) {
  if (!startIso || !endIso) return '—';
  const diffSec = Math.max(0, Math.floor((new Date(endIso) - new Date(startIso)) / 1000));
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  if (mins === 0) return `${secs}s`;
  return `${mins}m ${secs}s`;
}

export function getDishImage(image, category = '') {
  if (image && image.trim()) return image;
  const cat = category.toLowerCase();
  if (cat.includes('starter')) return '/dishes/starters.svg';
  if (cat.includes('main')) return '/dishes/main.svg';
  if (cat.includes('drink') || cat.includes('bev')) return '/dishes/drinks.svg';
  if (cat.includes('dessert') || cat.includes('sweet')) return '/dishes/desserts.svg';
  return '/dishes/default.svg';
}
