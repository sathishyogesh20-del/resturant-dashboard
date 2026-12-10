import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { db } from '../db/index.js';
import { env } from '../config/env.js';
import { getIO } from '../sockets/index.js';
import {
  ADMIN_COOKIE_NAME,
  clearAdminCookie,
  requireAdmin,
  setAdminCookie,
  signAdminToken,
} from '../middleware/auth.js';
import {
  checkLoginRateLimit,
  recordFailedLogin,
  resetLoginAttempts,
} from '../middleware/rateLimit.js';
import {
  attachItemsToOrders,
  formatInvoiceRow,
  getOrderById,
  getSessionOrders,
  getSettings,
  getTablesOverview,
} from '../services/dataHelpers.js';
import { roundMoney, sanitizeImageUrl, sanitizeText } from '../utils/sanitize.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const uploadsDir = path.resolve(__dirname, '../../uploads');

if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadsDir),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase() || '.png';
    const safeExt = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg'].includes(ext) ? ext : '.png';
    cb(null, `dish-${Date.now()}-${Math.round(Math.random() * 1e6)}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype && file.mimetype.startsWith('image/')) {
      cb(null, true);
    } else {
      cb(new Error('Only image files are allowed.'));
    }
  },
});

const router = express.Router();

function isAdminTokenValid(req) {
  const token = req.cookies?.[ADMIN_COOKIE_NAME];
  if (!token) return false;
  try {
    const payload = jwt.verify(token, env.jwtSecret);
    return payload?.role === 'admin';
  } catch {
    return false;
  }
}

// ---------- AUTH ROUTES (PUBLIC) ----------

router.get('/auth/status', (req, res) => {
  const adminRow = db.prepare('SELECT id FROM admin WHERE id = 1').get();
  res.json({
    hasPasscode: Boolean(adminRow),
    authenticated: isAdminTokenValid(req),
  });
});

router.post('/auth/setup', async (req, res) => {
  const existing = db.prepare('SELECT id FROM admin WHERE id = 1').get();
  if (existing) {
    return res.status(409).json({ error: 'Admin passcode is already configured.' });
  }

  const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
  const confirmPasscode =
    typeof req.body?.confirmPasscode === 'string' ? req.body.confirmPasscode : '';

  if (passcode.length < 6) {
    return res.status(400).json({ error: 'Passcode must be at least 6 characters.' });
  }
  if (passcode !== confirmPasscode) {
    return res.status(400).json({ error: 'Passcodes do not match.' });
  }

  const hash = await bcrypt.hash(passcode, 10);
  db.prepare('INSERT INTO admin (id, passcode_hash, updated_at) VALUES (1, ?, ?)').run(
    hash,
    new Date().toISOString()
  );

  const token = signAdminToken();
  setAdminCookie(res, token);
  return res.status(201).json({ ok: true });
});

router.post('/auth/login', checkLoginRateLimit, async (req, res) => {
  const adminRow = db.prepare('SELECT passcode_hash FROM admin WHERE id = 1').get();
  if (!adminRow) {
    return res.status(400).json({ error: 'Passcode not set up yet.' });
  }

  const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
  if (!passcode) {
    return res.status(400).json({ error: 'Passcode is required.' });
  }

  const valid = await bcrypt.compare(passcode, adminRow.passcode_hash);
  if (!valid) {
    const attempt = recordFailedLogin(req);
    if (attempt.locked) {
      return res.status(429).json({
        error: 'Too many failed attempts. Login locked for 5 minutes.',
        lockedUntil: attempt.lockedUntil,
      });
    }
    return res.status(401).json({
      error: `Invalid passcode. ${attempt.remainingAttempts} attempt(s) remaining before 5-minute lockout.`,
      remainingAttempts: attempt.remainingAttempts,
    });
  }

  resetLoginAttempts(req);
  const token = signAdminToken();
  setAdminCookie(res, token);
  return res.json({ ok: true });
});

router.post('/auth/logout', (_req, res) => {
  clearAdminCookie(res);
  res.json({ ok: true });
});

// ---------- PROTECTED ADMIN ROUTES ----------
router.use(requireAdmin);

router.post('/change-passcode', async (req, res) => {
  const currentPasscode =
    typeof req.body?.currentPasscode === 'string' ? req.body.currentPasscode : '';
  const newPasscode = typeof req.body?.newPasscode === 'string' ? req.body.newPasscode : '';
  const confirmPasscode =
    typeof req.body?.confirmPasscode === 'string' ? req.body.confirmPasscode : '';

  if (!currentPasscode) {
    return res.status(400).json({ error: 'Current passcode is required.' });
  }
  if (newPasscode.length < 6) {
    return res.status(400).json({ error: 'New passcode must be at least 6 characters.' });
  }
  if (newPasscode !== confirmPasscode) {
    return res.status(400).json({ error: 'New passcodes do not match.' });
  }

  const adminRow = db.prepare('SELECT passcode_hash FROM admin WHERE id = 1').get();
  const valid = await bcrypt.compare(currentPasscode, adminRow.passcode_hash);
  if (!valid) {
    return res.status(401).json({ error: 'Current passcode is incorrect.' });
  }

  const nextHash = await bcrypt.hash(newPasscode, 10);
  db.prepare('UPDATE admin SET passcode_hash = ?, updated_at = ? WHERE id = 1').run(
    nextHash,
    new Date().toISOString()
  );

  return res.json({ ok: true });
});

router.get('/dashboard', (_req, res) => {
  const tables = getTablesOverview();
  const rawOrders = db
    .prepare(`
      SELECT
        o.id,
        o.session_id,
        o.status,
        o.note,
        o.placed_at,
        o.received_at,
        o.preparing_at,
        o.ready_at,
        o.served_at,
        t.number AS table_number,
        s.status AS session_status
      FROM orders o
      JOIN sessions s ON s.id = o.session_id
      JOIN tables t ON t.id = s.table_id
      WHERE s.status = 'active'
      ORDER BY o.id DESC
    `)
    .all();

  // Compute round numbers within each active session
  const sessionOrderCounts = new Map();
  const ascOrders = [...rawOrders].sort((a, b) => a.id - b.id);
  for (const o of ascOrders) {
    const nextRound = (sessionOrderCounts.get(o.session_id) || 0) + 1;
    sessionOrderCounts.set(o.session_id, nextRound);
    o.round = nextRound;
  }

  const orders = attachItemsToOrders(rawOrders);
  res.json({ tables, orders, settings: getSettings() });
});

router.get('/tables/:number', (req, res) => {
  const tableNumber = Number(req.params.number);
  if (!Number.isInteger(tableNumber) || tableNumber < 1 || tableNumber > 10) {
    return res.status(400).json({ error: 'Invalid table number.' });
  }

  const table = db.prepare('SELECT * FROM tables WHERE number = ?').get(tableNumber);
  const activeSession = db
    .prepare("SELECT * FROM sessions WHERE table_id = ? AND status = 'active'")
    .get(table.id);

  const orders = activeSession ? getSessionOrders(activeSession.id) : [];
  res.json({ table, session: activeSession || null, orders });
});

const STATUS_FLOW = ['new', 'preparing', 'ready', 'served'];

router.patch('/orders/:orderId/status', (req, res) => {
  const orderId = Number(req.params.orderId);
  const nextStatus = sanitizeText(req.body?.status || '', 30);

  if (!Number.isInteger(orderId) || orderId <= 0) {
    return res.status(400).json({ error: 'Invalid order ID.' });
  }
  if (!STATUS_FLOW.includes(nextStatus)) {
    return res.status(400).json({ error: 'Invalid order status.' });
  }

  const existing = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  if (!existing) {
    return res.status(404).json({ error: 'Order not found.' });
  }

  const currentIdx = STATUS_FLOW.indexOf(existing.status);
  const nextIdx = STATUS_FLOW.indexOf(nextStatus);
  if (nextIdx < currentIdx) {
    return res.status(400).json({ error: 'Cannot move order backwards in workflow.' });
  }

  const now = new Date().toISOString();
  const updates = {
    status: nextStatus,
    preparing_at: existing.preparing_at,
    ready_at: existing.ready_at,
    served_at: existing.served_at,
  };

  if (nextIdx >= 1 && !updates.preparing_at) updates.preparing_at = now;
  if (nextIdx >= 2 && !updates.ready_at) updates.ready_at = now;
  if (nextIdx >= 3 && !updates.served_at) updates.served_at = now;

  db.prepare(`
    UPDATE orders
    SET status = @status,
        preparing_at = @preparing_at,
        ready_at = @ready_at,
        served_at = @served_at
    WHERE id = @id
  `).run({ ...updates, id: orderId });

  const order = getOrderById(orderId);
  const io = getIO();
  io.to('admin').emit('order:status-updated', order);
  io.to(`session:${order.session_id}`).emit('order:status-updated', order);

  return res.json({ order });
});

router.get('/invoices', (req, res) => {
  const tableFilter = req.query.table ? Number(req.query.table) : null;
  const dateFilter = sanitizeText(String(req.query.date || ''), 20);

  const conditions = [];
  const params = [];

  if (tableFilter && Number.isInteger(tableFilter) && tableFilter >= 1 && tableFilter <= 10) {
    conditions.push('i.table_number = ?');
    params.push(tableFilter);
  }
  if (dateFilter && /^\d{4}-\d{2}-\d{2}$/.test(dateFilter)) {
    conditions.push("substr(i.created_at, 1, 10) = ?");
    params.push(dateFilter);
  }

  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = db
    .prepare(`
      SELECT i.*, s.started_at, s.ended_at
      FROM invoices i
      LEFT JOIN sessions s ON s.id = i.session_id
      ${whereClause}
      ORDER BY i.id DESC
    `)
    .all(...params);

  const invoices = rows.map(formatInvoiceRow);

  // Compute daily summary (for selected date or today UTC/local ISO prefix)
  const targetDate =
    dateFilter && /^\d{4}-\d{2}-\d{2}$/.test(dateFilter)
      ? dateFilter
      : new Date().toISOString().slice(0, 10);

  const todayRows = db
    .prepare("SELECT * FROM invoices WHERE substr(created_at, 1, 10) = ?")
    .all(targetDate);

  let totalRevenue = 0;
  const dishCounts = new Map();
  for (const row of todayRows) {
    totalRevenue += Number(row.total) || 0;
    try {
      const items = JSON.parse(row.items_json);
      for (const item of items) {
        dishCounts.set(item.name, (dishCounts.get(item.name) || 0) + (Number(item.quantity) || 1));
      }
    } catch {
      // ignore malformed JSON
    }
  }

  const topDishes = Array.from(dishCounts.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);

  res.json({
    invoices,
    summary: {
      date: targetDate,
      totalRevenue: roundMoney(totalRevenue),
      invoiceCount: todayRows.length,
      topDishes,
    },
  });
});

router.get('/invoices/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid invoice ID.' });
  }
  const row = db
    .prepare(`
      SELECT i.*, s.started_at, s.ended_at
      FROM invoices i
      LEFT JOIN sessions s ON s.id = i.session_id
      WHERE i.id = ?
    `)
    .get(id);

  if (!row) {
    return res.status(404).json({ error: 'Invoice not found.' });
  }
  return res.json({ invoice: formatInvoiceRow(row) });
});

// ---------- MENU MANAGEMENT ----------

function broadcastMenuUpdate() {
  const items = db
    .prepare('SELECT * FROM menu_items ORDER BY category ASC, name ASC')
    .all();
  getIO().emit('menu:updated', { items });
  return items;
}

function parseMenuPayload(req, existing = null) {
  const name = sanitizeText(req.body?.name ?? existing?.name ?? '', 120);
  const description = sanitizeText(req.body?.description ?? existing?.description ?? '', 400);
  const category = sanitizeText(req.body?.category ?? existing?.category ?? '', 60);
  const priceRaw = req.body?.price ?? existing?.price;
  const price = Number(priceRaw);
  const prepRaw = req.body?.prep_minutes ?? req.body?.prepMinutes ?? existing?.prep_minutes ?? 10;
  const prepMinutes = Number(prepRaw);
  const availableRaw = req.body?.available ?? existing?.available ?? 1;
  const available =
    availableRaw === true || availableRaw === 'true' || availableRaw === 1 || availableRaw === '1'
      ? 1
      : 0;

  let image = existing?.image ?? '';
  if (req.file) {
    image = `/uploads/${req.file.filename}`;
  } else if (typeof req.body?.image === 'string') {
    image = sanitizeImageUrl(req.body.image);
  }

  if (!name) return { error: 'Dish name is required.' };
  if (!category) return { error: 'Category is required.' };
  if (!Number.isFinite(price) || price < 0 || price > 10000) {
    return { error: 'Price must be a valid non-negative number.' };
  }
  if (!Number.isInteger(prepMinutes) || prepMinutes < 1 || prepMinutes > 180) {
    return { error: 'Estimated prep time must be between 1 and 180 minutes.' };
  }

  return {
    data: {
      name,
      description,
      category,
      price: roundMoney(price),
      image,
      prep_minutes: prepMinutes,
      available,
    },
  };
}

router.get('/menu', (_req, res) => {
  const items = db
    .prepare('SELECT * FROM menu_items ORDER BY category ASC, name ASC')
    .all();
  res.json({ items });
});

router.post('/menu', upload.single('imageFile'), (req, res) => {
  const parsed = parseMenuPayload(req);
  if (parsed.error) {
    return res.status(400).json({ error: parsed.error });
  }

  const now = new Date().toISOString();
  const info = db
    .prepare(`
      INSERT INTO menu_items
        (name, description, category, price, image, prep_minutes, available, created_at, updated_at)
      VALUES
        (@name, @description, @category, @price, @image, @prep_minutes, @available, @now, @now)
    `)
    .run({ ...parsed.data, now });

  const item = db.prepare('SELECT * FROM menu_items WHERE id = ?').get(info.lastInsertRowid);
  broadcastMenuUpdate();
  return res.status(201).json({ item });
});

router.put('/menu/:id', upload.single('imageFile'), (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid menu item ID.' });
  }

  const existing = db.prepare('SELECT * FROM menu_items WHERE id = ?').get(id);
  if (!existing) {
    return res.status(404).json({ error: 'Dish not found.' });
  }

  const parsed = parseMenuPayload(req, existing);
  if (parsed.error) {
    return res.status(400).json({ error: parsed.error });
  }

  db.prepare(`
    UPDATE menu_items
    SET name = @name,
        description = @description,
        category = @category,
        price = @price,
        image = @image,
        prep_minutes = @prep_minutes,
        available = @available,
        updated_at = @now
    WHERE id = @id
  `).run({ ...parsed.data, now: new Date().toISOString(), id });

  const item = db.prepare('SELECT * FROM menu_items WHERE id = ?').get(id);
  broadcastMenuUpdate();
  return res.json({ item });
});

router.patch('/menu/:id/availability', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid menu item ID.' });
  }
  const existing = db.prepare('SELECT * FROM menu_items WHERE id = ?').get(id);
  if (!existing) {
    return res.status(404).json({ error: 'Dish not found.' });
  }

  const nextAvailable =
    typeof req.body?.available === 'boolean'
      ? req.body.available
        ? 1
        : 0
      : existing.available
        ? 0
        : 1;

  db.prepare('UPDATE menu_items SET available = ?, updated_at = ? WHERE id = ?').run(
    nextAvailable,
    new Date().toISOString(),
    id
  );

  const item = db.prepare('SELECT * FROM menu_items WHERE id = ?').get(id);
  broadcastMenuUpdate();
  return res.json({ item });
});

router.delete('/menu/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid menu item ID.' });
  }
  const existing = db.prepare('SELECT * FROM menu_items WHERE id = ?').get(id);
  if (!existing) {
    return res.status(404).json({ error: 'Dish not found.' });
  }

  db.prepare('DELETE FROM menu_items WHERE id = ?').run(id);
  broadcastMenuUpdate();
  return res.json({ ok: true, id });
});

// ---------- SETTINGS ----------

router.put('/settings', (req, res) => {
  const current = getSettings();
  const restaurantName = sanitizeText(
    req.body?.restaurant_name ?? current.restaurant_name,
    100
  );
  const taxPercent = Number(req.body?.tax_percent ?? current.tax_percent);
  const currency = sanitizeText(req.body?.currency ?? current.currency, 8) || '$';

  if (!restaurantName) {
    return res.status(400).json({ error: 'Restaurant name is required.' });
  }
  if (!Number.isFinite(taxPercent) || taxPercent < 0 || taxPercent > 50) {
    return res.status(400).json({ error: 'Tax percentage must be between 0 and 50.' });
  }

  db.prepare(
    'UPDATE settings SET restaurant_name = ?, tax_percent = ?, currency = ? WHERE id = 1'
  ).run(restaurantName, roundMoney(taxPercent), currency);

  const settings = getSettings();
  getIO().emit('settings:updated', { settings });
  return res.json({ settings });
});

export default router;
