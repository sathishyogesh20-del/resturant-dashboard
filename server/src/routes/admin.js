import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import multer from 'multer';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';
import { pool } from '../db/index.js';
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
  formatInvoiceRows,
  getOrderById,
  getSessionOrders,
  getSettings,
  getTablesOverview,
} from '../services/dataHelpers.js';
import { roundMoney, sanitizeImageUrl, sanitizeText } from '../utils/sanitize.js';
import { h } from '../utils/asyncHandler.js';

// Dish photos are kept in memory only long enough to be saved into the
// database (Render's disk is temporary, PostgreSQL is permanent).
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype && file.mimetype.startsWith('image/')) {
      cb(null, true);
    } else {
      cb(new Error('Only image files are allowed.'));
    }
  },
});

async function saveUploadedImage(file) {
  const ext = path.extname(file.originalname || '').toLowerCase();
  const safeExt = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg'].includes(ext) ? ext : '.png';
  const id = `dish-${uuidv4()}${safeExt}`;
  await pool.query('INSERT INTO uploaded_images (id, mime, data) VALUES ($1, $2, $3)', [
    id,
    file.mimetype || 'image/png',
    file.buffer,
  ]);
  return `/uploads/${id}`;
}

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

router.get(
  '/auth/status',
  h(async (req, res) => {
    const { rows } = await pool.query('SELECT id FROM admin WHERE id = 1');
    res.json({
      hasPasscode: rows.length > 0,
      authenticated: isAdminTokenValid(req),
    });
  })
);

router.post(
  '/auth/setup',
  h(async (req, res) => {
    const { rows: existing } = await pool.query('SELECT id FROM admin WHERE id = 1');
    if (existing.length) {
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
    // ON CONFLICT: if two people press "set passcode" at the same time, only the first wins
    const { rowCount } = await pool.query(
      `INSERT INTO admin (id, passcode_hash, updated_at) VALUES (1, $1, $2)
       ON CONFLICT (id) DO NOTHING`,
      [hash, new Date().toISOString()]
    );
    if (!rowCount) {
      return res.status(409).json({ error: 'Admin passcode is already configured.' });
    }

    const token = signAdminToken();
    setAdminCookie(res, token);
    return res.status(201).json({ ok: true });
  })
);

router.post(
  '/auth/login',
  checkLoginRateLimit,
  h(async (req, res) => {
    const { rows } = await pool.query('SELECT passcode_hash FROM admin WHERE id = 1');
    const adminRow = rows[0];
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
  })
);

router.post('/auth/logout', (_req, res) => {
  clearAdminCookie(res);
  res.json({ ok: true });
});

// ---------- PROTECTED ADMIN ROUTES ----------
router.use(requireAdmin);

router.post(
  '/change-passcode',
  h(async (req, res) => {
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

    const { rows } = await pool.query('SELECT passcode_hash FROM admin WHERE id = 1');
    const adminRow = rows[0];
    if (!adminRow) {
      return res.status(400).json({ error: 'Passcode not set up yet.' });
    }
    const valid = await bcrypt.compare(currentPasscode, adminRow.passcode_hash);
    if (!valid) {
      return res.status(401).json({ error: 'Current passcode is incorrect.' });
    }

    const nextHash = await bcrypt.hash(newPasscode, 10);
    await pool.query('UPDATE admin SET passcode_hash = $1, updated_at = $2 WHERE id = 1', [
      nextHash,
      new Date().toISOString(),
    ]);

    return res.json({ ok: true });
  })
);

router.get(
  '/dashboard',
  h(async (_req, res) => {
    const tables = await getTablesOverview();
    const { rows: rawOrders } = await pool.query(`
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
    `);

    // Compute round numbers within each active session
    const sessionOrderCounts = new Map();
    const ascOrders = [...rawOrders].sort((a, b) => a.id - b.id);
    for (const o of ascOrders) {
      const nextRound = (sessionOrderCounts.get(o.session_id) || 0) + 1;
      sessionOrderCounts.set(o.session_id, nextRound);
      o.round = nextRound;
    }

    const orders = await attachItemsToOrders(rawOrders);
    res.json({ tables, orders, settings: await getSettings() });
  })
);

router.get(
  '/tables/:number',
  h(async (req, res) => {
    const tableNumber = Number(req.params.number);
    if (!Number.isInteger(tableNumber) || tableNumber < 1 || tableNumber > 10) {
      return res.status(400).json({ error: 'Invalid table number.' });
    }

    const { rows: tableRows } = await pool.query('SELECT * FROM tables WHERE number = $1', [
      tableNumber,
    ]);
    const table = tableRows[0];
    const { rows: sessionRows } = await pool.query(
      "SELECT * FROM sessions WHERE table_id = $1 AND status = 'active'",
      [table.id]
    );
    const activeSession = sessionRows[0];

    const orders = activeSession ? await getSessionOrders(activeSession.id) : [];
    res.json({ table, session: activeSession || null, orders });
  })
);

const STATUS_FLOW = ['new', 'preparing', 'ready', 'served'];

router.patch(
  '/orders/:orderId/status',
  h(async (req, res) => {
    const orderId = Number(req.params.orderId);
    const nextStatus = sanitizeText(req.body?.status || '', 30);

    if (!Number.isInteger(orderId) || orderId <= 0) {
      return res.status(400).json({ error: 'Invalid order ID.' });
    }
    if (!STATUS_FLOW.includes(nextStatus)) {
      return res.status(400).json({ error: 'Invalid order status.' });
    }

    const { rows } = await pool.query('SELECT * FROM orders WHERE id = $1', [orderId]);
    const existing = rows[0];
    if (!existing) {
      return res.status(404).json({ error: 'Order not found.' });
    }

    const currentIdx = STATUS_FLOW.indexOf(existing.status);
    const nextIdx = STATUS_FLOW.indexOf(nextStatus);
    if (nextIdx < currentIdx) {
      return res.status(400).json({ error: 'Cannot move order backwards in workflow.' });
    }

    const now = new Date().toISOString();
    let preparingAt = existing.preparing_at;
    let readyAt = existing.ready_at;
    let servedAt = existing.served_at;

    if (nextIdx >= 1 && !preparingAt) preparingAt = now;
    if (nextIdx >= 2 && !readyAt) readyAt = now;
    if (nextIdx >= 3 && !servedAt) servedAt = now;

    await pool.query(
      `UPDATE orders
       SET status = $1, preparing_at = $2, ready_at = $3, served_at = $4
       WHERE id = $5`,
      [nextStatus, preparingAt, readyAt, servedAt, orderId]
    );

    const order = await getOrderById(orderId);
    const io = getIO();
    io.to('admin').emit('order:status-updated', order);
    io.to(`session:${order.session_id}`).emit('order:status-updated', order);

    return res.json({ order });
  })
);

router.get(
  '/invoices',
  h(async (req, res) => {
    const tableFilter = req.query.table ? Number(req.query.table) : null;
    const dateFilter = sanitizeText(String(req.query.date || ''), 20);
    const validDate = /^\d{4}-\d{2}-\d{2}$/.test(dateFilter);
    const dayExpr = "to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD')";

    const conditions = [];
    const params = [];

    if (tableFilter && Number.isInteger(tableFilter) && tableFilter >= 1 && tableFilter <= 10) {
      params.push(tableFilter);
      conditions.push(`i.table_number = $${params.length}`);
    }
    if (validDate) {
      params.push(dateFilter);
      conditions.push(`${dayExpr.replace('created_at', 'i.created_at')} = $${params.length}`);
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const { rows } = await pool.query(
      `SELECT i.*, s.started_at, s.ended_at
       FROM invoices i
       LEFT JOIN sessions s ON s.id = i.session_id
       ${whereClause}
       ORDER BY i.id DESC`,
      params
    );

    const invoices = await formatInvoiceRows(rows);

    // Daily summary (selected date, or today in UTC)
    const targetDate = validDate ? dateFilter : new Date().toISOString().slice(0, 10);

    const { rows: todayRows } = await pool.query(
      `SELECT * FROM invoices WHERE ${dayExpr} = $1`,
      [targetDate]
    );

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
  })
);

router.get(
  '/invoices/:id',
  h(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid invoice ID.' });
    }
    const { rows } = await pool.query(
      `SELECT i.*, s.started_at, s.ended_at
       FROM invoices i
       LEFT JOIN sessions s ON s.id = i.session_id
       WHERE i.id = $1`,
      [id]
    );

    if (!rows[0]) {
      return res.status(404).json({ error: 'Invoice not found.' });
    }
    return res.json({ invoice: await formatInvoiceRow(rows[0]) });
  })
);

// ---------- MENU MANAGEMENT ----------

async function broadcastMenuUpdate() {
  const { rows: items } = await pool.query(
    'SELECT * FROM menu_items ORDER BY category ASC, name ASC'
  );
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

  // A newly uploaded file is saved to the database after validation passes
  let image = existing?.image ?? '';
  if (!req.file && typeof req.body?.image === 'string') {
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

router.get(
  '/menu',
  h(async (_req, res) => {
    const { rows: items } = await pool.query(
      'SELECT * FROM menu_items ORDER BY category ASC, name ASC'
    );
    res.json({ items });
  })
);

router.post(
  '/menu',
  upload.single('imageFile'),
  h(async (req, res) => {
    const parsed = parseMenuPayload(req);
    if (parsed.error) {
      return res.status(400).json({ error: parsed.error });
    }
    const d = parsed.data;
    if (req.file) d.image = await saveUploadedImage(req.file);

    const now = new Date().toISOString();
    const { rows } = await pool.query(
      `INSERT INTO menu_items
         (name, description, category, price, image, prep_minutes, available, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)
       RETURNING *`,
      [d.name, d.description, d.category, d.price, d.image, d.prep_minutes, d.available, now]
    );

    await broadcastMenuUpdate();
    return res.status(201).json({ item: rows[0] });
  })
);

router.put(
  '/menu/:id',
  upload.single('imageFile'),
  h(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid menu item ID.' });
    }

    const { rows: existingRows } = await pool.query('SELECT * FROM menu_items WHERE id = $1', [id]);
    const existing = existingRows[0];
    if (!existing) {
      return res.status(404).json({ error: 'Dish not found.' });
    }

    const parsed = parseMenuPayload(req, existing);
    if (parsed.error) {
      return res.status(400).json({ error: parsed.error });
    }
    const d = parsed.data;
    if (req.file) d.image = await saveUploadedImage(req.file);

    const { rows } = await pool.query(
      `UPDATE menu_items
       SET name = $1, description = $2, category = $3, price = $4, image = $5,
           prep_minutes = $6, available = $7, updated_at = $8
       WHERE id = $9
       RETURNING *`,
      [d.name, d.description, d.category, d.price, d.image, d.prep_minutes, d.available, new Date().toISOString(), id]
    );

    await broadcastMenuUpdate();
    return res.json({ item: rows[0] });
  })
);

router.patch(
  '/menu/:id/availability',
  h(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid menu item ID.' });
    }
    const { rows: existingRows } = await pool.query('SELECT * FROM menu_items WHERE id = $1', [id]);
    const existing = existingRows[0];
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

    const { rows } = await pool.query(
      'UPDATE menu_items SET available = $1, updated_at = $2 WHERE id = $3 RETURNING *',
      [nextAvailable, new Date().toISOString(), id]
    );

    await broadcastMenuUpdate();
    return res.json({ item: rows[0] });
  })
);

router.delete(
  '/menu/:id',
  h(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid menu item ID.' });
    }
    const { rowCount } = await pool.query('DELETE FROM menu_items WHERE id = $1', [id]);
    if (!rowCount) {
      return res.status(404).json({ error: 'Dish not found.' });
    }

    await broadcastMenuUpdate();
    return res.json({ ok: true, id });
  })
);

// ---------- SETTINGS ----------

router.put(
  '/settings',
  h(async (req, res) => {
    const current = await getSettings();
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

    await pool.query(
      'UPDATE settings SET restaurant_name = $1, tax_percent = $2, currency = $3 WHERE id = 1',
      [restaurantName, roundMoney(taxPercent), currency]
    );

    const settings = await getSettings();
    getIO().emit('settings:updated', { settings });
    return res.json({ settings });
  })
);

export default router;
